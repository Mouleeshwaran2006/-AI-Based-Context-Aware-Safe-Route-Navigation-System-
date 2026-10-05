function registerNavigationSocket(socket) {
	socket.emit('connection:ready', { socketId: socket.id });
}

module.exports = registerNavigationSocket;
