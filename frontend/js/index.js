const idPlayer = getIdPlayer();
const socket = new WebSocket(`ws://localhost:8080?idPlayer=${idPlayer}`);
const TOAST_MILLISECONDS = 3000;
const GAME_BANNER_MILLISECONDS = 2500;
let pendingPlayerName = null;
let toastTimer;

/**
 * Returns the player id of this tab. It stays the same after a reload.
 *
 * @returns {string}
 */
function getIdPlayer() {
    let idPlayer = sessionStorage.getItem("idPlayer");

    if (idPlayer === null) {
        idPlayer = crypto.randomUUID();
        sessionStorage.setItem("idPlayer", idPlayer);
    }

    return idPlayer;
}

document.addEventListener("DOMContentLoaded", () => {

    showPage("lobby-page");
    showPlayerName(sessionStorage.getItem("playerName"));

    socket.addEventListener("message", (event) => {
        handleServerMessage(JSON.parse(event.data));
    });

    document.getElementById("find-room-button").addEventListener("click", () => {
        findRoom();
    });

    document.getElementById("player-name-input").addEventListener("keypress", (event) => {
        if (event.key === "Enter") {
            findRoom();
        }
    });

    document.getElementById("leave-room-button").addEventListener("click", () => {
        socket.send(JSON.stringify({type: "leaveRoom"}));
    });

    document.getElementById("start-game-button").addEventListener("click", () => {
        socket.send(JSON.stringify({type: "startGame"}));
    });

    document.getElementById("cancel-search-button").addEventListener("click", () => {
        socket.send(JSON.stringify({type: "cancelSearch"}));
    });

    document.getElementById("player-name-edit-button").addEventListener("click", () => {
        if (isEditingPlayerName()) {
            savePlayerName();
        } else {
            startEditingPlayerName();
        }
    });

    document.getElementById("player-name-edit-input").addEventListener("keypress", (event) => {
        if (event.key === "Enter") {
            savePlayerName();
        }
    });

    document.getElementById("message-input").addEventListener("keypress", (event) => {
        if (event.key === "Enter" && document.getElementById("message-input").value.trim()) {
            sendMessage(document.getElementById("message-input").value);
            document.getElementById("message-input").value = "";
        }
    });

    // Undo the keyboard shortcut that turns a double space into ". "
    const messageInput = document.getElementById("message-input");
    let previousMessageValue = "";
    messageInput.addEventListener("input", () => {
        const isDoubleSpaceShortcut = previousMessageValue.endsWith(" ")
            && messageInput.value === previousMessageValue.slice(0, -1) + ". ";
        if (isDoubleSpaceShortcut) {
            messageInput.value = previousMessageValue + " ";
        }
        previousMessageValue = messageInput.value;
    });

    document.getElementById("send-message-button").addEventListener("click", () => {
        if (document.getElementById("message-input").value.trim()) {
            sendMessage(document.getElementById("message-input").value);
            document.getElementById("message-input").value = "";
        }
    });
});

function findRoom() {
    const playerName = document.getElementById("player-name-input").value.trim()
        || sessionStorage.getItem("playerName");

    if (!playerName) {
        return;
    }

    pendingPlayerName = playerName;
    socket.send(JSON.stringify({type: "findRoom", playerName}));
}

/**
 * Keeps the name after the server accepted it.
 */
function commitPendingPlayerName() {
    if (pendingPlayerName === null) {
        return;
    }

    sessionStorage.setItem("playerName", pendingPlayerName);
    document.getElementById("player-name-input").value = "";
    showPlayerName(pendingPlayerName);
    pendingPlayerName = null;
}

/**
 * Shows a short message in the top right corner.
 *
 * @param {string} text
 * @param {"error"|"success"} type
 */
function showToast(text, type = "error") {
    const toast = document.getElementById("toast");
    const toastBar = document.getElementById("toast-bar");
    document.getElementById("toast-text").textContent = text;
    toast.dataset.type = type;
    toast.hidden = false;
    // Restart the countdown animation, also when a toast is already visible.
    toastBar.style.animation = "none";
    void toastBar.offsetWidth;
    toastBar.style.animation = `toast-countdown ${TOAST_MILLISECONDS}ms linear forwards`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        toast.hidden = true;
    }, TOAST_MILLISECONDS);
}

/**
 * Shows the "Game starts" banner in the middle of the screen. It fades out by itself.
 */
function showGameBanner() {
    const banner = document.getElementById("game-banner");
    banner.hidden = false;
    // Restart the animation, also when the banner was shown before.
    banner.style.animation = "none";
    void banner.offsetWidth;
    banner.style.animation = `game-banner-fade ${GAME_BANNER_MILLISECONDS}ms ease-out forwards`;
}

/**
 * Shows the own name in the top left corner. Without a name it stays hidden.
 *
 * @param {string|null} playerName
 */
function showPlayerName(playerName) {
    const display = document.getElementById("player-name-display");
    document.getElementById("player-name-value").textContent = playerName ?? "";
    display.hidden = !playerName;
    document.getElementById("player-name-input").hidden = Boolean(playerName);
}

function isEditingPlayerName() {
    return !document.getElementById("player-name-edit-input").hidden;
}

/**
 * Switches the name display between text mode and edit mode.
 *
 * @param {boolean} isEditing
 */
function setPlayerNameEditing(isEditing) {
    document.getElementById("player-name-text").hidden = isEditing;
    document.getElementById("player-name-edit-input").hidden = !isEditing;
    document.getElementById("player-name-edit-button").textContent = isEditing ? "💾" : "✏️";
    document.getElementById("player-name-edit-button").title = isEditing ? "Save name" : "Edit name";
}

function startEditingPlayerName() {
    const input = document.getElementById("player-name-edit-input");
    input.value = sessionStorage.getItem("playerName") ?? "";
    setPlayerNameEditing(true);
    input.focus();
}

function savePlayerName() {
    const playerName = document.getElementById("player-name-edit-input").value.trim();

    if (!playerName) {
        return;
    }

    sessionStorage.setItem("playerName", playerName);
    showPlayerName(playerName);
    setPlayerNameEditing(false);
    socket.send(JSON.stringify({type: "rename", playerName}));
}

function sendMessage(text) {
    socket.send(JSON.stringify({type: "chat", text}));
}

/**
 * Reacts to a message from the server.
 *
 * @param {{type: string, roomName?: string, messages: string[]}} message
 */
function handleServerMessage(message) {
    if (message.type === "players") {
        renderPlayers(message.playerNames);
        return;
    }

    if (message.type === "error") {
        pendingPlayerName = null;
        showToast(message.message);
        return;
    }

    if (message.type === "gameStarted") {
        document.getElementById("start-game-button").hidden = true;
        showGameBanner();
        return;
    }

    if (message.type === "joined") {
        commitPendingPlayerName();
        showRoom(message.roomName);
        document.getElementById("start-game-button").hidden = message.hasStarted;
    }

    renderMessages(message.messages);
}

/**
 * Shows the page that belongs to the room. The waiting room shows a hint in the lobby.
 *
 * @param {string} roomName
 */
function showRoom(roomName) {
    const isWaiting = roomName === "waiting";
    document.getElementById("find-room-button").hidden = isWaiting;
    document.getElementById("waiting-hint").hidden = !isWaiting;
    document.getElementById("player-name-edit-button").hidden = roomName !== "lobby";

    if (roomName !== "lobby") {
        setPlayerNameEditing(false);
    }

    if (roomName === "lobby" || isWaiting) {
        showPage("lobby-page");
        return;
    }

    showPage("game-page");
}

/**
 * Shows exactly one page and hides the others.
 *
 * @param {string} idPage
 */
function showPage(idPage) {
    for (const page of document.querySelectorAll("#lobby-page, #game-page")) {
        page.style.display = page.id === idPage ? "" : "none";
    }
}

/**
 * Replaces the content of the messages box with the given messages.
 *
 * @param {string[]} messages
 */
function renderMessages(messages) {
    const messagesBox = document.getElementById("messages-box");
    messagesBox.replaceChildren();

    for (const message of messages) {
        const messageElement = document.createElement("div");
        const nameElement = document.createElement("span");
        nameElement.className = "message-sender";
        nameElement.textContent = `${message.playerName}: `;
        messageElement.append(nameElement, message.text);
        messagesBox.appendChild(messageElement);
    }

    messagesBox.scrollTop = messagesBox.scrollHeight;
}

/**
 * Replaces the content of the player list with the given names.
 *
 * @param {string[]} playerNames
 */
function renderPlayers(playerNames) {
    const playerList = document.getElementById("player-list");
    playerList.replaceChildren();

    for (const playerName of playerNames) {
        const playerElement = document.createElement("li");
        playerElement.textContent = playerName;
        playerList.appendChild(playerElement);
    }
}
