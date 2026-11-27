const { Server } = require('socket.io');
const jwt = require('jsonwebtoken');
const { JWT_SECRET } = require('../config/env');
const { corsOrigin } = require('../config/cors');
const { accountExists } = require('./accountCheck');

let io;

// The same events the screens already listen for, so no new client code is needed
const RESYNC_EVENTS = ['update_summary', 'update_expenses', 'update_groups', 'update_notifications'];

const init = (server) => {
    io = new Server(server, {
        cors: {
            origin: corsOrigin,
            methods: ["GET", "POST"],
            credentials: true
        },
        // Detect dead connections (phone locked, network switch) faster than the 25s + 20s defaults
        pingInterval: 10000,
        pingTimeout: 8000,
        // After a short drop, Socket.io replays the events the client missed, in order.
        // (Not possible after the server restarts, e.g. waking from sleep: see the resync below.)
        connectionStateRecovery: {
            maxDisconnectionDuration: 2 * 60 * 1000,
            skipMiddlewares: false
        }
    });

    io.use((socket, next) => {
        const token = socket.handshake.auth.token;
        if (!token) {
            return next(new Error('Authentication error: No token provided'));
        }

        let decoded;
        try {
            decoded = jwt.verify(token, JWT_SECRET);
        } catch {
            return next(new Error('Authentication error: Invalid token'));
        }
        accountExists(decoded.userId)
            .then(exists => {
                if (!exists) return next(new Error('Authentication error: Account no longer exists'));
                socket.user = decoded;
                next();
            })
            .catch(() => next(new Error('Authentication error: Could not verify account')));
    });

    io.on('connection', (socket) => {
        const userId = socket.user.userId;
        console.log(`User connected: ${userId} (Socket: ${socket.id})`);

        // Join a private room for this user (restored automatically when the connection was recovered)
        socket.join(`user_${userId}`);

        // Fresh connection or a drop that could not be recovered: events may have been missed, so tell this
        // client to refetch. Without a groupId the screens refresh whatever group they are showing.
        if (!socket.recovered) {
            RESYNC_EVENTS.forEach(event => socket.emit(event, {}));
        }

        socket.on('disconnect', () => {
            console.log(`User disconnected: ${userId}`);
        });
    });

    return io;
};

const getIO = () => {
    if (!io) {
        throw new Error('Socket.io not initialized!');
    }
    return io;
};

const emitToUser = (userId, event, data) => {
    if (io) {
        io.to(`user_${userId}`).emit(event, data);
    }
};

const emitToGroup = (groupId, members, event, data) => {
    if (io && members && Array.isArray(members)) {
        members.forEach(memberId => {
            io.to(`user_${memberId}`).emit(event, data);
        });
    }
};

module.exports = {
    init,
    getIO,
    emitToUser,
    emitToGroup
};
