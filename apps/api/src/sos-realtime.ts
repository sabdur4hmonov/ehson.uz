import {
  Injectable,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { Socket } from 'node:net';
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { Actor, Cache, Database } from './core';
import { requireSosActor, sosPilot } from './sos-policy';

const channel = 'ehson:sos:notice';
const protocol = 'ehson-sos-v1';

type Ticket = { sub: string; kind: string; nonce: string };
type Signal = {
  alertId: string;
  recipients: string[];
  source: string;
  incoming: boolean;
};

@Injectable()
export class SosRealtime
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly connections = new Map<WebSocket, string>();
  private readonly source = randomUUID();
  private listeners?: ReturnType<Cache['redis']['duplicate']>;
  private server?: Server;
  private sockets?: WebSocketServer;

  constructor(
    private readonly adapter: HttpAdapterHost,
    private readonly db: Database,
    private readonly cache: Cache,
    private readonly jwt: JwtService,
  ) {}

  async onApplicationBootstrap() {
    if (!sosPilot()) return;
    this.server = this.adapter.httpAdapter.getHttpServer() as Server;
    this.sockets = new WebSocketServer({
      noServer: true,
      maxPayload: 512,
      handleProtocols: (protocols) =>
        protocols.has(protocol) ? protocol : false,
    });
    this.server.on('upgrade', this.upgrade);
    this.listeners = this.cache.redis.duplicate();
    this.listeners.on('error', () => undefined);
    this.listeners.on('message', (_channel, raw) => {
      try {
        const signal = JSON.parse(raw) as Signal;
        if (signal.source !== this.source) this.deliver(signal);
      } catch {
        /* Ignore data outside the SOS signal format. */
      }
    });
    await this.listeners.subscribe(channel).catch(() => undefined);
  }

  async ticket(actor: Actor) {
    await requireSosActor(this.db, actor);
    return {
      ticket: await this.jwt.signAsync(
        { sub: actor.id, kind: 'sos-websocket', nonce: randomUUID() },
        { expiresIn: 60 },
      ),
      expiresIn: 60,
    };
  }

  private readonly upgrade = (
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ) => {
    void this.connect(request, socket, head).catch(() => socket.destroy());
  };

  private async connect(
    request: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ) {
    if (!(socket instanceof Socket)) return socket.destroy();
    const path = new URL(request.url ?? '/', 'http://localhost');
    if (path.pathname !== '/sos/live') return socket.destroy();
    const [requestedProtocol, token, extra] = (
      request.headers['sec-websocket-protocol'] ?? ''
    )
      .split(',')
      .map((value) => value.trim());
    const server = this.sockets;
    if (
      requestedProtocol !== protocol ||
      !token ||
      token.length > 2000 ||
      extra ||
      !server
    )
      return socket.destroy();
    socket.setTimeout(5_000, () => socket.destroy());
    const claims = await this.jwt.verifyAsync<Ticket>(token);
    if (claims.kind !== 'sos-websocket' || !claims.nonce)
      return socket.destroy();
    const actor = await this.db.user.findUnique({
      where: { id: claims.sub },
      select: { id: true, roles: true, myidVerified: true },
    });
    if (!actor) return socket.destroy();
    await requireSosActor(this.db, actor);
    const firstUse = await this.cache.redis.set(
      `ehson:sos:ticket:${claims.nonce}`,
      '1',
      'EX',
      120,
      'NX',
    );
    if (firstUse !== 'OK' || socket.destroyed) return socket.destroy();
    socket.setTimeout(0);
    server.handleUpgrade(request, socket, head, (client) => {
      this.connections.set(client, actor.id);
      client.on('close', () => this.connections.delete(client));
      client.on('error', () => client.terminate());
      client.on('message', () => client.close(1008));
      client.send(JSON.stringify({ type: 'ready' }));
    });
  }

  async notify(alertId: string, recipients: string[], incoming = false) {
    if (!recipients.length) return;
    const signal = { alertId, recipients, source: this.source, incoming };
    this.deliver(signal);
    await this.cache.redis
      .publish(channel, JSON.stringify(signal))
      .catch(() => undefined);
  }

  private deliver({ alertId, recipients, incoming }: Signal) {
    if (typeof alertId !== 'string' || !Array.isArray(recipients)) return;
    const audience = new Set(recipients);
    const event = JSON.stringify({
      type: 'sos-update',
      alertId,
      incoming: incoming === true,
    });
    for (const [client, id] of this.connections) {
      if (audience.has(id) && client.readyState === WebSocket.OPEN)
        client.send(event);
    }
  }

  onApplicationShutdown() {
    this.server?.removeListener('upgrade', this.upgrade);
    for (const socket of this.connections.keys()) socket.terminate();
    this.sockets?.close();
    this.listeners?.disconnect();
  }
}
