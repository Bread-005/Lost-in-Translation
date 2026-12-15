const {WebSocketServer, WebSocket} = require('ws');

const PORT = 8080;
const messages = [];

/**
 * Sends a message to every connected client.
 */
function writeMessage(server, sender, message) {
    messages.push(message);

    for (const client of server.clients) {
        if (client.readyState === WebSocket.OPEN) {
            console.log(messages);
            client.send(JSON.stringify(messages));
        }
    }
}

/**
 * Starts the WebSocket server and relays chat messages between clients.
 */
function startServer() {
    const server = new WebSocketServer({port: PORT});

    server.on('connection', (socket) => {
        socket.send(JSON.stringify(messages));

        socket.on('message', (data) => {
            writeMessage(server, socket, data.toString());
        });
    });

    console.log(`WebSocket server listening on port ${PORT}`);
}

startServer();
