import { Logger, NotFoundException } from '@nestjs/common'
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
  /** Salle de la liste suivie. */
  listRoom: string
}

type ShoppingSocket = Socket<Record<string, never>, ShoppingServerEvents, never, SocketData>

/** Toutes les connexions du groupe, quelle que soit la liste suivie. */
const groupRoom = (groupId: string) => `group:${groupId}`
/** Personnes qui suivent une même liste : celle du groupe ou une liste restreinte. */
const groupListRoom = (groupId: string) => `group-list:${groupId}`
const restrictedRoom = (listId: string) => `list:${listId}`

/**
 * Temps réel de la liste de courses. Le canal ne fait que diffuser : toutes les
 * modifications passent par les routes HTTP, protégées par `GroupTokenGuard`.
 * À la connexion, on vérifie le même jeton de groupe (dans `auth`) que le
 * garde, puis on rejoint la salle de la liste demandée (`auth.listId`, sinon celle
 * du groupe).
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
    const listId = typeof auth.listId === 'string' ? auth.listId : undefined
    let list: ShoppingListDto
    try {
      list = this.shopping.getList({ groupId: group.id, memberId: memberId ?? undefined, listId })
    } catch (error) {
      if (error instanceof NotFoundException) client.emit('closed')
      else this.logger.error(error)
      client.disconnect(true)
      return
    }
    const listRoom = listId === undefined ? groupListRoom(group.id) : restrictedRoom(listId)
    client.data = { groupId: group.id, memberId, listRoom }
    // Avant toute attente : une écriture entre la lecture et l'entrée en salle serait perdue.
    const joined = client.join([groupRoom(group.id), listRoom])
    client.emit('list', list)
    await joined
    await this.emitPresence(listRoom)
  }

  async handleDisconnect(client: ShoppingSocket): Promise<void> {
    const listRoom = client.data?.listRoom
    if (listRoom) await this.emitPresence(listRoom)
  }

  /** Envoie la liste à jour aux personnes qui l'ont ouverte. */
  broadcastList(groupId: string, list: ShoppingListDto): void {
    const target = list.memberIds === null ? groupListRoom(groupId) : restrictedRoom(list.id)
    this.server.to(target).emit('list', list)
  }

  /** Prévient que la liste restreinte vient d'être supprimée. */
  closeList(listId: string): void {
    this.server.to(restrictedRoom(listId)).emit('closed')
  }

  /** Coupe les connexions du groupe (lien régénéré). */
  disconnectGroup(groupId: string): void {
    this.server.in(groupRoom(groupId)).disconnectSockets(true)
  }

  private async emitPresence(listRoom: string): Promise<void> {
    const sockets = await this.server.in(listRoom).fetchSockets()
    const memberIds = [
      ...new Set(sockets.map((s) => s.data.memberId).filter((id): id is string => id !== null)),
    ]
    this.server.to(listRoom).emit('presence', memberIds)
  }
}
