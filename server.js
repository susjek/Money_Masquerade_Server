const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Servir los archivos del juego
app.use(express.static('public'));

const rooms = {}; // Aquí guardamos las salas activas

io.on('connection', (socket) => {
    console.log('Un jugador se ha conectado:', socket.id);

    // 1. CREAR SALA (Estilo Kahoot)
    socket.on('create_room', (callback) => {
        const roomCode = Math.random().toString(36).substring(2, 6).toUpperCase(); // Genera código de 4 letras
        rooms[roomCode] = { host: socket.id, players: [socket.id] };
        
        socket.join(roomCode);
        callback({ success: true, code: roomCode });
        console.log(`Sala creada: ${roomCode}`);
    });

    // 2. UNIRSE A SALA CON CÓDIGO
    socket.on('join_room', (roomCode, callback) => {
        const code = roomCode.toUpperCase();
        if (rooms[code]) {
            rooms[code].players.push(socket.id);
            socket.join(code);
            callback({ success: true });
            
            // Avisar a todos en la sala que entró alguien nuevo
            io.to(code).emit('player_joined', { totalPlayers: rooms[code].players.length });
        } else {
            callback({ success: false, message: 'La sala no existe o el código es incorrecto.' });
        }
    });

    socket.on('disconnect', () => {
        console.log('Jugador desconectado:', socket.id);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Servidor de Money Masquerade listo en http://localhost:${PORT}`);
});