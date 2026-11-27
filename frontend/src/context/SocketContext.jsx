import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from '../auth/AuthContext';

const SocketContext = createContext(null);

const socketUrl = () => {
    const apiBase = import.meta.env.VITE_API_BASE_URL || '/api';
    if (import.meta.env.VITE_SOCKET_URL) return import.meta.env.VITE_SOCKET_URL;
    // A relative API base ("/api") means the dev server proxies to the backend: connect to this same origin
    if (apiBase.startsWith('/')) return window.location.origin;
    return apiBase.replace(/\/api\/?$/, '');
};

/** One authenticated Socket.io connection while signed in; the server pushes "something changed" events. */
export const SocketProvider = ({ children }) => {
    const { token } = useAuth();
    const [socket, setSocket] = useState(null);

    useEffect(() => {
        if (!token) return undefined;
        const connection = io(socketUrl(), { auth: { token } });
        setSocket(connection);
        return () => {
            connection.disconnect();
            setSocket(null);
        };
    }, [token]);

    return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export const useSocket = () => useContext(SocketContext);

/** Calls `onEvent` whenever any of the given server events arrives. */
// eslint-disable-next-line react-refresh/only-export-components
export const useSocketEvents = (events, onEvent) => {
    const socket = useSocket();
    const handlerRef = useRef(onEvent);
    useEffect(() => {
        handlerRef.current = onEvent;
    });

    const eventKey = events.join(',');
    useEffect(() => {
        if (!socket) return undefined;
        const handler = (payload) => handlerRef.current(payload);
        const names = eventKey.split(',');
        names.forEach(name => socket.on(name, handler));
        return () => names.forEach(name => socket.off(name, handler));
    }, [socket, eventKey]);
};

/**
 * Optional speed-up: refetch right when the app returns to the foreground or the device comes back online,
 * instead of waiting for Socket.io to notice the dead connection and reconnect. Reconnects themselves are
 * handled by the server (it re-sends the update events when a client connects), not here.
 */
// eslint-disable-next-line react-refresh/only-export-components
export const useResync = (onResync) => {
    const handlerRef = useRef(onResync);
    useEffect(() => {
        handlerRef.current = onResync;
    });

    useEffect(() => {
        let last = 0;
        const run = () => {
            const now = Date.now();
            if (now - last < 2000) return;
            last = now;
            handlerRef.current();
        };
        const onVisible = () => { if (document.visibilityState === 'visible') run(); };
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('online', run);
        return () => {
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('online', run);
        };
    }, []);
};
