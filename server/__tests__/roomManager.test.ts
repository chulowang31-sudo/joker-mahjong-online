import { describe, expect, it } from 'vitest';
import type { ServerToClientMessage } from '../../src/engine/onlineTypes';
import { OnlineRoomManager, type ClientPeer } from '../roomManager';

function createMockPeer(id: string) {
  const messages: ServerToClientMessage[] = [];
  const peer: ClientPeer = {
    id,
    send: (msg) => messages.push(msg),
  };
  return { peer, messages };
}

describe('在线联机房间管理器 OnlineRoomManager（2 真人 + 2 人机与防偷看脱敏）', () => {
  it('支持房主建房、朋友输码入座、开局视角脱敏防偷看、以及双方切牌同步', () => {
    const mgr = new OnlineRoomManager(10);
    const host = createMockPeer('p_host');
    const friend = createMockPeer('p_friend');

    // 1. 房主建 2 真人 + 2 人机房间
    mgr.createRoom(host.peer, {
      name: '小明',
      avatar: '🐼',
      complexity: 'standard',
      targetHumans: 2,
    });
    const hostJoined = host.messages.find((m) => m.type === 'room_joined');
    expect(hostJoined && hostJoined.type === 'room_joined').toBe(true);
    if (!hostJoined || hostJoined.type !== 'room_joined') return;
    const code = hostJoined.room.code;
    expect(code.length).toBeGreaterThanOrEqual(4);
    expect(hostJoined.yourSeat).toBe(0);

    // 2. 朋友用房间号加入坐进 1 号位
    mgr.joinRoom(friend.peer, {
      code,
      name: '小红',
      avatar: '🐯',
    });
    const friendJoined = friend.messages.find((m) => m.type === 'room_joined');
    expect(friendJoined && friendJoined.type === 'room_joined').toBe(true);
    if (!friendJoined || friendJoined.type !== 'room_joined') return;
    expect(friendJoined.yourSeat).toBe(1);

    // 3. 房主开始对局
    mgr.startMatch(host.peer, false);
    const hostStateMsg = [...host.messages].reverse().find((m) => m.type === 'room_state');
    const friendStateMsg = [...friend.messages].reverse().find((m) => m.type === 'room_state');
    expect(hostStateMsg && hostStateMsg.type === 'room_state' && hostStateMsg.state).toBeTruthy();
    expect(friendStateMsg && friendStateMsg.type === 'room_state' && friendStateMsg.state).toBeTruthy();
    if (
      !hostStateMsg ||
      hostStateMsg.type !== 'room_state' ||
      !hostStateMsg.state ||
      !friendStateMsg ||
      friendStateMsg.type !== 'room_state' ||
      !friendStateMsg.state
    ) {
      return;
    }

    // 防偷看校验：房主能看 seat 0 真牌，但看 seat 1 全部是 hidden_ 占位牌！
    expect(hostStateMsg.state.activeHumanSeat).toBe(0);
    expect(hostStateMsg.state.handoffToSeat).toBeNull();
    expect(hostStateMsg.state.seats[0].hand.every((t) => !t.id.startsWith('hidden_'))).toBe(true);
    expect(hostStateMsg.state.seats[1].hand.every((t) => t.id.startsWith('hidden_'))).toBe(true);

    // 反过来：朋友能看 seat 1 真牌，但看 seat 0 全部是 hidden_ 占位牌！
    expect(friendStateMsg.state.activeHumanSeat).toBe(1);
    expect(friendStateMsg.state.seats[1].hand.every((t) => !t.id.startsWith('hidden_'))).toBe(true);
    expect(friendStateMsg.state.seats[0].hand.every((t) => t.id.startsWith('hidden_'))).toBe(true);

    // 4. 房主切牌后，朋友同步收到更新的牌河与回合状态
    const dropTileId = hostStateMsg.state.seats[0].drawnTile!.id;
    mgr.handleGameAction(host.peer, { action: 'discard', tileId: dropTileId });
    const latestFriend = [...friend.messages].reverse().find((m) => m.type === 'room_state');
    expect(latestFriend && latestFriend.type === 'room_state' && latestFriend.state).toBeTruthy();
    if (latestFriend && latestFriend.type === 'room_state' && latestFriend.state) {
      expect(latestFriend.state.seats[0].discards.length).toBe(1);
    }

    // 5. 断线带 token 重连回原座位，手牌不丢
    mgr.leaveRoom(friend.peer, true);
    const friendReconn = createMockPeer('p_friend_reconn');
    mgr.joinRoom(friendReconn.peer, {
      code,
      name: '小红',
      avatar: '🐯',
      token: friendJoined.token,
    });
    const reconnMsg = friendReconn.messages.find((m) => m.type === 'room_joined');
    expect(reconnMsg && reconnMsg.type === 'room_joined' && reconnMsg.yourSeat).toBe(1);
    expect(reconnMsg && reconnMsg.type === 'room_joined' && reconnMsg.state).toBeTruthy();
  });
});
