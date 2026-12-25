const idPlayer = getIdPlayer();
const SERVER_URL = 'wss://lost-in-translation-d7te.onrender.com';
const socket = new WebSocket(`${SERVER_URL}?idPlayer=${idPlayer}`);
const TOAST_MILLISECONDS = 3000;
const GAME_BANNER_MILLISECONDS = 2500;
let pendingPlayerName = null;
let ruleOptions = [];
let guessedRuleName = null;
let isGuessSubmitted = false;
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

    updateConnectionOverlay();
    socket.addEventListener("open", updateConnectionOverlay);
    socket.addEventListener("close", updateConnectionOverlay);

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

    document.getElementById("rule-guess-header").addEventListener("click", () => {
        toggleRuleGuessBox();
    });

    document.getElementById("rule-search-input").addEventListener("input", () => {
        renderRuleList();
    });

    document.getElementById("rule-guess-submit").addEventListener("click", () => {
        socket.send(JSON.stringify({type: "guessRule", ruleName: guessedRuleName}));
        isGuessSubmitted = true;
        guessedRuleName = null;
        renderRuleList();
    });

    document.getElementById("send-message-button").addEventListener("click", () => {
        if (document.getElementById("message-input").value.trim()) {
            sendMessage(document.getElementById("message-input").value);
            document.getElementById("message-input").value = "";
        }
    });
});

/**
 * Shows a spinner while the socket connects. Shows a hint when the connection is lost.
 * The overlay blocks all clicks, so nothing can be sent before the socket is open.
 */
function updateConnectionOverlay() {
    const overlay = document.getElementById("connection-overlay");
    const isClosed = socket.readyState === WebSocket.CLOSING || socket.readyState === WebSocket.CLOSED;
    overlay.hidden = socket.readyState === WebSocket.OPEN;
    overlay.dataset.state = isClosed ? "closed" : "connecting";
    document.getElementById("connection-text").textContent = isClosed
        ? "Connection lost. Please reload the page."
        : "Connecting to server...";
}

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
        renderRuleOptions(message.ruleOptions);
        showGameBanner();
        return;
    }

    if (message.type === "gameEnded") {
        document.getElementById("start-game-button").hidden = false;
        guessedRuleName = null;
        isGuessSubmitted = false;
        renderRuleOptions([]);
        return;
    }

    if (message.type === "joined") {
        commitPendingPlayerName();
        showRoom(message.roomName);
        document.getElementById("start-game-button").hidden = message.hasStarted;
        guessedRuleName = null;
        isGuessSubmitted = message.hasSubmittedGuess;
        renderRuleOptions(message.hasStarted ? message.ruleOptions : []);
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
        if (message.systemType !== undefined) {
            messageElement.classList.add(`system-${message.systemType}`);
        }

        const nameElement = document.createElement("span");
        nameElement.className = "message-sender";
        nameElement.textContent = `${message.playerName}: `;
        messageElement.append(nameElement, message.text);
        messagesBox.appendChild(messageElement);
    }

    messagesBox.scrollTop = messagesBox.scrollHeight;
}

/**
 * Stores all rules and shows them in the guess box. Without rules the box stays hidden.
 *
 * @param {{name: string, description: string}[]} newRuleOptions
 */
function renderRuleOptions(newRuleOptions) {
    ruleOptions = newRuleOptions;
    document.getElementById("rule-guess-box").hidden = ruleOptions.length === 0;
    renderRuleList();
}

/**
 * Collapses or expands the guess box. The arrow points up while the box is open.
 */
function toggleRuleGuessBox() {
    const guessBox = document.getElementById("rule-guess-box");
    const toggleButton = document.getElementById("rule-guess-toggle");
    const isCollapsed = guessBox.classList.toggle("collapsed");
    toggleButton.textContent = isCollapsed ? "▼" : "▲";
    toggleButton.title = isCollapsed ? "Expand" : "Collapse";
    toggleButton.setAttribute("aria-expanded", String(!isCollapsed));
}

/**
 * Shows the rules that match the search text. An empty search shows all rules.
 */
function renderRuleList() {
    const ruleList = document.getElementById("rule-list");
    const searchText = document.getElementById("rule-search-input").value.trim().toLowerCase();
    ruleList.replaceChildren();
    document.getElementById("rule-guess-submit").hidden = guessedRuleName === null || isGuessSubmitted;

    for (const ruleOption of ruleOptions) {
        if (!ruleOption.description.toLowerCase().includes(searchText)) {
            continue;
        }

        const ruleElement = document.createElement("button");
        ruleElement.className = "rule-item";
        ruleElement.textContent = ruleOption.description;
        ruleElement.disabled = isGuessSubmitted;
        ruleElement.classList.toggle("selected", ruleOption.name === guessedRuleName);
        ruleElement.addEventListener("click", () => {
            guessedRuleName = guessedRuleName === ruleOption.name ? null : ruleOption.name;
            renderRuleList();
        });
        ruleList.appendChild(ruleElement);
    }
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
