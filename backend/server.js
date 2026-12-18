import {WebSocketServer, WebSocket} from "ws";
import {rules, getRuleByName} from "./rules.js";

const PORT = 8080;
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
    sendJson(session.socket, {
        type: 'joined',
        roomName,
        messages: getMessagesFor(room, idPlayer),
        hasStarted: room.hasStarted,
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

    for (const idPlayer of room.idPlayers) {
        sendJson(sessions.get(idPlayer).socket, {
            type: 'messages',
            messages: getMessagesFor(room, idPlayer),
        });
    }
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

    [...room.idPlayers].forEach((idRoomPlayer, index) => {
        sessions.get(idRoomPlayer).ruleName = shuffledRules[index].name;
    });
    room.hasStarted = true;

    for (const idRoomPlayer of room.idPlayers) {
        sendJson(sessions.get(idRoomPlayer).socket, {type: 'gameStarted'});
    }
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
 * Starts the WebSocket server. Every new player starts in the lobby.
 */
function startServer() {
    const server = new WebSocketServer({port: PORT});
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

    console.log(`WebSocket server listening on port ${PORT}`);
}

startServer();
