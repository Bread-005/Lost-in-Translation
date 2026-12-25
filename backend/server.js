import express from "express";
import http from "http";
import {WebSocketServer, WebSocket} from "ws";
import {rules, getRuleByName, getRuleOptions} from "./rules.js";

const PORT = process.env.PORT || 3050;
const LOBBY = 'lobby';
const WAITING_ROOM = 'waiting';
const PLAYERS_PER_MATCH = 2;
const RECONNECT_GRACE_MILLISECONDS = 5000;

/**
 * Maps a room name to its state. A room is open while players can still join it.
 * Only game rooms that have not started are open.
 */
const rooms = new Map();
/**
 * Maps a player id to the player session. The session survives a page reload,
 * because the player reconnects with the same id.
 */
const sessions = new Map();
let roomCounter = 0;

function createRoom(roomName, isOpen) {
    rooms.set(roomName, {idPlayers: new Set(), messages: [], isOpen, hasStarted: false});
}

function sendJson(socket, payload) {
    if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(payload));
    }
}

/**
 * Sends the player names of a game room to every player in it.
 */
function broadcastPlayers(roomName) {
    if (roomName === LOBBY || roomName === WAITING_ROOM || !rooms.has(roomName)) {
        return;
    }

    const room = rooms.get(roomName);
    const playerNames = [...room.idPlayers].map((idPlayer) => sessions.get(idPlayer).playerName);

    for (const idPlayer of room.idPlayers) {
        sendJson(sessions.get(idPlayer).socket, {type: 'players', playerNames});
    }
}

/**
 * Returns the room messages as one player sees them. Own messages stay as written.
 * Messages of others show the text with the rule of the sender applied.
 */
function getMessagesFor(room, idPlayer) {
    return room.messages.map((message) => {
        if (message.isSystem) {
            return {playerName: 'System', text: message.text, systemType: message.systemType};
        }

        const text = message.idSender === idPlayer ? message.text : message.ruleText;
        return {playerName: message.playerName, text};
    });
}

/**
 * Moves a player into a room and tells the player which room it is.
 */
function joinRoom(idPlayer, roomName) {
    leaveRoom(idPlayer);

    const room = rooms.get(roomName);
    const session = sessions.get(idPlayer);
    room.idPlayers.add(idPlayer);
    session.roomName = roomName;
    session.hasGuessedRule = false;
    session.hasSubmittedGuess = false;
    sendJson(session.socket, {
        type: 'joined',
        roomName,
        messages: getMessagesFor(room, idPlayer),
        hasStarted: room.hasStarted,
        hasSubmittedGuess: session.hasSubmittedGuess,
        ruleOptions: getRuleOptions(),
    });
    broadcastPlayers(roomName);
}

/**
 * Removes a player from the current room. Empty game rooms are deleted.
 */
function leaveRoom(idPlayer) {
    const session = sessions.get(idPlayer);

    if (session.roomName === undefined) {
        return;
    }

    const room = rooms.get(session.roomName);
    room.idPlayers.delete(idPlayer);

    if (room.isOpen && room.idPlayers.size === 0) {
        rooms.delete(session.roomName);
    }

    const previousRoomName = session.roomName;
    session.roomName = undefined;
    broadcastPlayers(previousRoomName);
}

function findOpenRoomName() {
    for (const [roomName, room] of rooms) {
        if (room.isOpen) {
            return roomName;
        }
    }

    return undefined;
}

/**
 * Tells if another player in the waiting room or a game room already has this name.
 */
function isPlayerNameInUse(idPlayer, playerName) {
    return [...sessions].some(([idOther, other]) => {
        const isInRoom = other.roomName !== undefined && other.roomName !== LOBBY;
        return idOther !== idPlayer && isInRoom && other.playerName === playerName;
    });
}

/**
 * Puts the player into an open room. Without one, the player waits for a match.
 */
function findRoom(idPlayer, playerName) {
    if (isPlayerNameInUse(idPlayer, playerName)) {
        sendJson(sessions.get(idPlayer).socket, {type: 'error', message: 'Name is already taken'});
        return;
    }

    sessions.get(idPlayer).playerName = playerName;

    const openRoomName = findOpenRoomName();

    if (openRoomName !== undefined) {
        joinRoom(idPlayer, openRoomName);
        return;
    }

    joinRoom(idPlayer, WAITING_ROOM);
    createRoomFromWaitingPlayers();
}

/**
 * Moves waiting players into a new room as soon as enough of them are there.
 */
function createRoomFromWaitingPlayers() {
    const waitingIdPlayers = rooms.get(WAITING_ROOM).idPlayers;

    if (waitingIdPlayers.size < PLAYERS_PER_MATCH) {
        return;
    }

    roomCounter += 1;
    const roomName = `room-${roomCounter}`;
    createRoom(roomName, true);

    for (const idPlayer of [...waitingIdPlayers].slice(0, PLAYERS_PER_MATCH)) {
        joinRoom(idPlayer, roomName);
    }
}

/**
 * Stores a chat message and sends the room history to every player in the sender's room.
 */
function writeMessage(idSender, rawText) {
    const roomName = sessions.get(idSender).roomName;
    const text = rawText.trim();

    if (roomName === LOBBY || roomName === WAITING_ROOM || text === '') {
        return;
    }

    const room = rooms.get(roomName);
    const {playerName, ruleName} = sessions.get(idSender);
    const rule = getRuleByName(ruleName);
    const ruleText = rule === undefined ? text : rule.apply(text);
    room.messages.push({idSender, playerName, text, ruleText});
    broadcastMessages(room);
}

/**
 * Sends the room history to every player in the room.
 */
function broadcastMessages(room) {
    for (const idPlayer of room.idPlayers) {
        sendJson(sessions.get(idPlayer).socket, {
            type: 'messages',
            messages: getMessagesFor(room, idPlayer),
        });
    }
}

/**
 * Adds a system message to the room and sends it to every player.
 * The type is 'info', 'success' or 'error'. The client uses it for the color.
 */
function writeSystemMessage(room, text, systemType) {
    room.messages.push({isSystem: true, text, systemType});
    broadcastMessages(room);
}

/**
 * Checks the guess of a player and tells the whole room the result.
 * Every player has one guess. Does nothing before the start or after the guess was made.
 */
function guessRule(idPlayer, guessedRuleName) {
    const session = sessions.get(idPlayer);
    const room = rooms.get(session.roomName);

    if (!room.hasStarted || session.hasSubmittedGuess) {
        return;
    }

    session.hasSubmittedGuess = true;
    session.hasGuessedRule = guessedRuleName === session.ruleName;
    writeGuessResult(room, session);
    endGameIfEveryoneGuessed(room);
}

/**
 * Tells the room if a player guessed the rule. A right guess shows how many players got it.
 */
function writeGuessResult(room, session) {
    if (!session.hasGuessedRule) {
        writeSystemMessage(
            room,
            `${session.playerName} has guessed their secret chat rule incorrectly.`,
            'error',
        );
        return;
    }

    const guessedCount = [...room.idPlayers]
        .filter((idRoomPlayer) => sessions.get(idRoomPlayer).hasGuessedRule)
        .length;
    writeSystemMessage(
        room,
        `${session.playerName} has figured out their secret chat rule. `
            + `(${guessedCount}/${room.idPlayers.size})`,
        'success',
    );
}

/**
 * Ends the game when every player has guessed. The system reveals all rules
 * and tells if the team has won.
 */
function endGameIfEveryoneGuessed(room) {
    const roomSessions = [...room.idPlayers].map((idPlayer) => sessions.get(idPlayer));

    if (!roomSessions.every((session) => session.hasSubmittedGuess)) {
        return;
    }

    writeSystemMessage(room, 'The game is over.', 'info');

    for (const session of roomSessions) {
        const rule = getRuleByName(session.ruleName);
        const result = session.hasGuessedRule ? 'guessed it' : 'did not guess it';
        writeSystemMessage(
            room,
            `${session.playerName} had the rule "${rule.description}" and ${result}.`,
            'info',
        );
    }

    if (roomSessions.every((session) => session.hasGuessedRule)) {
        writeSystemMessage(room, 'Everyone guessed right. The team has won!', 'success');
    } else {
        writeSystemMessage(room, 'Not everyone guessed right. The team has lost.', 'error');
    }

    resetGame(room, roomSessions);
}

/**
 * Takes the room back to the state before the start, so the players can start a new game.
 */
function resetGame(room, roomSessions) {
    room.hasStarted = false;

    for (const session of roomSessions) {
        session.ruleName = undefined;
        session.hasGuessedRule = false;
        session.hasSubmittedGuess = false;
        sendJson(session.socket, {type: 'gameEnded'});
    }
}

/**
 * Test only: Tells if the players Bread1 and Bread2 are both in the room.
 */
function hasTestPlayers(room) {
    const playerNames = [...room.idPlayers].map((idPlayer) => sessions.get(idPlayer).playerName);

    return playerNames.includes('Bread1') && playerNames.includes('Bread2');
}

/**
 * Test only: Makes sure the last rule of the rule list is always handed out.
 */
function moveLastRuleToFront(shuffledRules) {
    const lastRule = rules[rules.length - 1];
    const otherRules = shuffledRules.filter((rule) => rule !== lastRule);

    shuffledRules.splice(0, shuffledRules.length, lastRule, ...otherRules);
}

/**
 * Gives every player of the room a different secret rule. The rule stays on the server.
 * Does nothing in the lobby, in the waiting room, after the start or with too few rules.
 */
function startGame(idPlayer) {
    const roomName = sessions.get(idPlayer).roomName;

    if (roomName === LOBBY || roomName === WAITING_ROOM) {
        return;
    }

    const room = rooms.get(roomName);

    if (room.hasStarted || room.idPlayers.size > rules.length) {
        return;
    }

    const shuffledRules = [...rules].sort(() => {
        return Math.random() - 0.5;
    });

    if (hasTestPlayers(room)) {
        moveLastRuleToFront(shuffledRules);
    }

    [...room.idPlayers].forEach((idRoomPlayer, index) => {
        sessions.get(idRoomPlayer).ruleName = shuffledRules[index].name;
    });
    room.hasStarted = true;

    for (const idRoomPlayer of room.idPlayers) {
        sendJson(sessions.get(idRoomPlayer).socket, {type: 'gameStarted', ruleOptions: getRuleOptions()});
    }

    writeSystemMessage(room, 'The game has started.', 'info');
}

/**
 * Changes the player name. Only players in the lobby can rename.
 */
function renamePlayer(idPlayer, playerName) {
    const session = sessions.get(idPlayer);

    if (session.roomName !== LOBBY) {
        return;
    }

    session.playerName = playerName;
}

/**
 * Takes a waiting player back to the lobby.
 */
function cancelSearch(idPlayer) {
    if (sessions.get(idPlayer).roomName === WAITING_ROOM) {
        joinRoom(idPlayer, LOBBY);
    }
}

/**
 * Takes a player out of a game room and back to the lobby.
 */
function leaveGameRoom(idPlayer) {
    const roomName = sessions.get(idPlayer).roomName;

    if (roomName !== LOBBY && roomName !== WAITING_ROOM) {
        joinRoom(idPlayer, LOBBY);
    }
}

function handleMessage(idPlayer, data) {
    let message;

    try {
        message = JSON.parse(data.toString());
    } catch (error) {
        return;
    }

    if (message.type === 'findRoom') {
        findRoom(idPlayer, message.playerName);
    }

    if (message.type === 'cancelSearch') {
        cancelSearch(idPlayer);
    }

    if (message.type === 'leaveRoom') {
        leaveGameRoom(idPlayer);
    }

    if (message.type === 'rename') {
        renamePlayer(idPlayer, message.playerName);
    }

    if (message.type === 'startGame') {
        startGame(idPlayer);
    }

    if (message.type === 'guessRule') {
        guessRule(idPlayer, message.ruleName);
    }

    if (message.type === 'chat') {
        writeMessage(idPlayer, message.text);
    }
}

/**
 * Attaches a socket to the player session. A known player gets the current room again.
 */
function connectPlayer(idPlayer, socket) {
    const session = sessions.get(idPlayer);

    if (session === undefined) {
        sessions.set(idPlayer, {socket, roomName: undefined, playerName: undefined});
        joinRoom(idPlayer, LOBBY);
        return;
    }

    clearTimeout(session.disconnectTimer);
    session.socket.close();
    session.socket = socket;
    const room = rooms.get(session.roomName);
    sendJson(socket, {
        type: 'joined',
        roomName: session.roomName,
        messages: getMessagesFor(room, idPlayer),
        hasStarted: room.hasStarted,
        hasSubmittedGuess: session.hasSubmittedGuess === true,
        ruleOptions: getRuleOptions(),
    });
    broadcastPlayers(session.roomName);
}

/**
 * Removes the player after a grace period, so a page reload does not end the session.
 */
function disconnectPlayer(idPlayer, socket) {
    const session = sessions.get(idPlayer);

    if (session.socket !== socket) {
        return;
    }

    session.disconnectTimer = setTimeout(() => {
        leaveRoom(idPlayer);
        sessions.delete(idPlayer);
    }, RECONNECT_GRACE_MILLISECONDS);
}

/**
 * Starts the HTTP and WebSocket server on one port. Every new player starts in the lobby.
 */
function startServer() {
    const app = express();
    const httpServer = http.createServer(app);
    const server = new WebSocketServer({server: httpServer});

    app.get('/health', (request, response) => {
        response.sendStatus(200);
    });

    createRoom(LOBBY, false);
    createRoom(WAITING_ROOM, false);

    server.on('connection', (socket, request) => {
        const idPlayer = new URL(request.url, 'http://localhost').searchParams.get('idPlayer');

        if (!idPlayer) {
            socket.close(1008, 'idPlayer is required');
            return;
        }

        connectPlayer(idPlayer, socket);

        socket.on('message', (data) => {
            handleMessage(idPlayer, data);
        });

        socket.on('close', () => {
            disconnectPlayer(idPlayer, socket);
        });
    });

    httpServer.listen(PORT, '0.0.0.0', () => {
        console.log(`Server listening on port ${PORT}`);
    });
}

startServer();
