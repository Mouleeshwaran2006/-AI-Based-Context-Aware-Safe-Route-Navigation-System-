const registerNavigationSocket = require('./navigationSocket');

function registerSocketHandlers(io) {
	io.on('connection', (socket) => {
		registerNavigationSocket(socket);
	});
}

module.exports = registerSocketHandlers;
