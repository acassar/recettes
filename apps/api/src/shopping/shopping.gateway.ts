import { Logger } from '@nestjs/common'
import {
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets'
import type { Server, Socket } from 'socket.io'
import {
  SHOPPING_SOCKET_PATH,
  type ShoppingListDto,
  type ShoppingServerEvents,
  type ShoppingSocketAuth,
} from '@recettes/shared'
import { GroupsService } from '../groups/groups.service.js'
import { ShoppingService } from './shopping.service.js'

interface SocketData {
  groupId: string
  memberId: string | null
}

type ShoppingSocket = Socket<Record<string, never>, ShoppingServerEvents, never, SocketData>

const room = (groupId: string) => `group:${groupId}`

/**
 * Temps réel de la liste de courses. Le canal ne fait que diffuser : toutes les
 * modifications passent par les routes HTTP, protégées par `GroupTokenGuard`.
 * À la connexion, on vérifie le même jeton de groupe (dans `auth`) que le
 * garde, puis on rejoint la salle du groupe.
 */
@WebSocketGateway({ path: SHOPPING_SOCKET_PATH, serveClient: false })
export class ShoppingGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(ShoppingGateway.name)

  @WebSocketServer()
  private readonly server!: Server<Record<string, never>, ShoppingServerEvents, never, SocketData>

  constructor(
    private readonly groups: GroupsService,
    private readonly shopping: ShoppingService,
  ) {
    // Le jeton n'est vérifié qu'à la connexion : un lien changé coupe les connexions ouvertes.
    groups.onTokenRegenerated((groupId) => this.disconnectGroup(groupId))
  }

  async handleConnection(client: ShoppingSocket): Promise<void> {
    const auth = (client.handshake.auth ?? {}) as Partial<ShoppingSocketAuth>
    const group = typeof auth.token === 'string' ? this.groups.findByToken(auth.token) : undefined
    if (!group) {
      client.disconnect(true)
      return
    }
    const memberId =
      typeof auth.memberId === 'string' && this.groups.findMember(group.id, auth.memberId)
        ? auth.memberId
        : null
    client.data = { groupId: group.id, memberId }
    await client.join(room(group.id))
    try {
      client.emit('list', this.shopping.getList(group.id))
    } catch (error) {
      this.logger.error(error)
    }
    await this.emitPresence(group.id)
  }

  async handleDisconnect(client: ShoppingSocket): Promise<void> {
    const groupId = client.data?.groupId
    if (groupId) await this.emitPresence(groupId)
  }

  /** Envoie la liste à jour à toutes les personnes du groupe qui l'ont ouverte. */
  broadcastList(groupId: string, list: ShoppingListDto): void {
    this.server.to(room(groupId)).emit('list', list)
  }

  /** Coupe les connexions du groupe (lien régénéré). */
  disconnectGroup(groupId: string): void {
    this.server.in(room(groupId)).disconnectSockets(true)
  }

  private async emitPresence(groupId: string): Promise<void> {
    const sockets = await this.server.in(room(groupId)).fetchSockets()
    const memberIds = [
      ...new Set(sockets.map((s) => s.data.memberId).filter((id): id is string => id !== null)),
    ]
    this.server.to(room(groupId)).emit('presence', memberIds)
  }
}
