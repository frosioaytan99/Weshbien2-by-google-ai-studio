import type {Server as HttpServer} from 'http';
import {WebSocketServer, WebSocket} from 'ws';
import {and, eq} from 'drizzle-orm';
import {db} from '../db/index.ts';
import {conversationMembers, profiles} from '../db/schema.ts';
import {parseSessionCookie, resolveTokenToProfile} from '../middleware/auth.ts';

const clientsByProfile = new Map<number, Set<WebSocket>>();

export function setupWebSocketServer(server: HttpServer) {
  const wss = new WebSocketServer({noServer: true});

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', 'http://localhost');
      if (url.pathname !== '/ws') {
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', async (ws, req) => {
    let connectedProfileId: number | null = null;
    let connectedMeta: {id: number; pseudo: string; displayName: string} | null =
      null;
    const activeTypingConvs = new Set<number>();

    const broadcastTyping = async (convId: number, isTyping: boolean) => {
      if (!connectedMeta) return;
      try {
        const members = await db
          .select({profileId: conversationMembers.profileId})
          .from(conversationMembers)
          .where(eq(conversationMembers.conversationId, convId));
        const isMember = members.some((m) => m.profileId === connectedMeta!.id);
        if (!isMember) return;
        const recipientIds = members
          .map((m) => m.profileId)
          .filter((id) => id !== connectedMeta!.id);
        if (recipientIds.length === 0) return;
        emitToProfiles(recipientIds, 'typing:update', {
          conversationId: convId,
          profileId: connectedMeta.id,
          pseudo: connectedMeta.pseudo,
          displayName: connectedMeta.displayName,
          isTyping,
        });
      } catch {
        // ignorer erreurs transitoires
      }
    };

    const registerToken = async (token: string) => {
      try {
        const resolved = await resolveTokenToProfile(token);
        if (!resolved || resolved.profile.status !== 'active') {
          ws.close(4003, 'Accès refusé');
          return;
        }

        connectedProfileId = resolved.profile.id;
        connectedMeta = {
          id: resolved.profile.id,
          pseudo: resolved.profile.pseudo,
          displayName: resolved.profile.displayName,
        };
        let set = clientsByProfile.get(connectedProfileId);
        if (!set) {
          set = new Set();
          clientsByProfile.set(connectedProfileId, set);
        }
        set.add(ws);

        await db
          .update(profiles)
          .set({isOnline: true, lastSeenAt: new Date()})
          .where(eq(profiles.id, connectedProfileId));

        ws.send(
          JSON.stringify({
            type: 'auth:ok',
            profileId: connectedProfileId,
          }),
        );
      } catch {
        ws.close(4001, 'Session invalide');
      }
    };

    try {
      const url = new URL(req.url || '/', 'http://localhost');
      const queryToken = url.searchParams.get('token');
      const cookieToken = parseSessionCookie(req.headers.cookie);
      const tokenToUse = queryToken || cookieToken;
      if (tokenToUse) {
        await registerToken(tokenToUse);
      }
    } catch {
      // ignore malformed URL
    }

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          token?: string;
          conversationId?: number;
        };
        if (
          msg.type === 'auth' &&
          typeof msg.token === 'string' &&
          !connectedProfileId
        ) {
          await registerToken(msg.token);
        } else if (msg.type === 'ping') {
          ws.send(JSON.stringify({type: 'pong'}));
        } else if (
          (msg.type === 'typing:start' || msg.type === 'typing:stop') &&
          typeof msg.conversationId === 'number' &&
          Number.isInteger(msg.conversationId) &&
          msg.conversationId > 0 &&
          connectedMeta
        ) {
          const isTyping = msg.type === 'typing:start';
          if (isTyping) {
            activeTypingConvs.add(msg.conversationId);
          } else {
            activeTypingConvs.delete(msg.conversationId);
          }
          await broadcastTyping(msg.conversationId, isTyping);
        }
      } catch {
        // ignore invalid json
      }
    });

    ws.on('close', async () => {
      if (connectedMeta && activeTypingConvs.size > 0) {
        for (const convId of activeTypingConvs) {
          await broadcastTyping(convId, false);
        }
        activeTypingConvs.clear();
      }
      if (connectedProfileId !== null) {
        const set = clientsByProfile.get(connectedProfileId);
        if (set) {
          set.delete(ws);
          if (set.size === 0) {
            clientsByProfile.delete(connectedProfileId);
            try {
              await db
                .update(profiles)
                .set({isOnline: false, lastSeenAt: new Date()})
                .where(
                  and(
                    eq(profiles.id, connectedProfileId),
                    eq(profiles.isOnline, true),
                  ),
                );
            } catch {
              // ignore cleanup errors
            }
          }
        }
      }
    });
  });

  return wss;
}

export function emitToProfiles(
  profileIds: number[],
  eventType: string,
  payload: unknown,
) {
  const message = JSON.stringify({type: eventType, payload});
  for (const id of profileIds) {
    const sockets = clientsByProfile.get(id);
    if (!sockets) continue;
    for (const sock of sockets) {
      if (sock.readyState === WebSocket.OPEN) {
        sock.send(message);
      }
    }
  }
}
