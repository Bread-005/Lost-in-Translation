const socket = new WebSocket("ws://localhost:8080");

document.addEventListener("DOMContentLoaded", () => {

    document.getElementById("game-page").style.display = "none";

    socket.addEventListener("message", (event) => {
        renderMessages(JSON.parse(event.data));
    });

    document.getElementById("message-input").addEventListener("keypress", (event) => {
        if (event.key === "Enter" && document.getElementById("message-input").value.trim()) {
            sendMessage(document.getElementById("message-input").value);
            document.getElementById("message-input").value = "";
        }
    });

    document.getElementById("send-message-button").addEventListener("click", () => {
        if (document.getElementById("message-input").value.trim()) {
            sendMessage(document.getElementById("message-input").value);
            document.getElementById("message-input").value = "";
        }
    });
});

function sendMessage(message) {
    socket.send(message);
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
        messageElement.textContent = message;
        messagesBox.appendChild(messageElement);
    }

    messagesBox.scrollTop = messagesBox.scrollHeight;
}
