(function (global) {
  'use strict';
  const VH = (global.VelvetHoldem = global.VelvetHoldem || {});

  const HOST_SECURITY_CODE = '888888';

  const PEERJS_CDNS = [
    'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
    'https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js',
  ];

  let peerLoadPromise = null;

  function loadPeerJS() {
    if (global.Peer) return Promise.resolve(global.Peer);
    if (peerLoadPromise) return peerLoadPromise;

    peerLoadPromise = new Promise((resolve, reject) => {
      let idx = 0;
      function tryNext() {
        if (idx >= PEERJS_CDNS.length) {
          peerLoadPromise = null;
          reject(new Error('无法加载联机组件 PeerJS，请检查网络连接'));
          return;
        }
        const script = document.createElement('script');
        script.src = PEERJS_CDNS[idx++];
        script.async = true;
        script.onload = () => {
          if (global.Peer) resolve(global.Peer);
          else tryNext();
        };
        script.onerror = () => tryNext();
        document.head.appendChild(script);
      }
      tryNext();
    });
    return peerLoadPromise;
  }

  function roomCodeToPeerId(code) {
    const clean = String(code || '').trim().toLowerCase();
    // Deterministic FNV-1a hex hash so Unicode / any room code maps to a valid PeerJS ID
    let hash = 2166136261;
    for (let i = 0; i < clean.length; i++) {
      hash ^= clean.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    const hex = (hash >>> 0).toString(16).padStart(8, '0');
    const ascii = clean.replace(/[^a-z0-9]/g, '').slice(0, 14) || 'room';
    return `vh-poker-v1-${ascii}-${hex}`;
  }

  class OnlineRoomManager {
    constructor() {
      this.peer = null;
      this.role = null; // 'host' | 'guest' | null
      this.roomCode = '';
      this.password = '';
      this.maxSeats = 6;
      this.aiDiff = 'gto';
      this.mySeat = 0;
      this.myName = '玩家';
      this.started = false;

      // Host tracks connections: Map<peerId, { conn, seat, name }>
      this.guests = new Map();
      // Guest tracks single connection to host
      this.hostConn = null;
      this.roster = []; // [{ seat, name, isHost }]
      this.callbacks = {};
    }

    setCallbacks(cbs) {
      this.callbacks = cbs || {};
    }

    _emit(name, payload) {
      if (this.callbacks[name]) this.callbacks[name](payload);
    }

    disconnect() {
      if (this.hostConn) {
        try { this.hostConn.close(); } catch (_) {}
      }
      for (const g of this.guests.values()) {
        try { g.conn.close(); } catch (_) {}
      }
      if (this.peer) {
        try { this.peer.destroy(); } catch (_) {}
      }
      this.peer = null;
      this.hostConn = null;
      this.guests.clear();
      this.role = null;
      this.started = false;
      this.roster = [];
    }

    async createRoom({ roomCode, password, securityCode, nickname, maxSeats, aiDiff }) {
      const sec = String(securityCode || '').trim();
      if (!sec) throw new Error('请输入建房安全码');
      if (sec !== HOST_SECURITY_CODE) throw new Error('建房安全码错误，无权创建联机房间');

      const code = String(roomCode || '').trim();
      const pass = String(password || '').trim();
      if (!code) throw new Error('请输入房间号');
      if (!pass) throw new Error('请设置房间密码');

      this.disconnect();
      const Peer = await loadPeerJS();

      this.role = 'host';
      this.roomCode = code;
      this.password = pass;
      this.maxSeats = Math.max(2, Math.min(9, Number(maxSeats) || 6));
      this.aiDiff = aiDiff || 'gto';
      this.myName = (nickname || '房主').trim().slice(0, 12);
      this.mySeat = 0;
      this.started = false;
      this.roster = [{ seat: 0, name: this.myName, isHost: true }];

      const peerId = roomCodeToPeerId(code);

      return new Promise((resolve, reject) => {
        const peer = new Peer(peerId, { debug: 0 });
        this.peer = peer;

        let settled = false;
        const timer = global.setTimeout(() => {
          if (!settled) {
            settled = true;
            this.disconnect();
            reject(new Error('连接联机信令服务器超时，请稍后重试'));
          }
        }, 12000);

        peer.on('open', () => {
          if (settled) return;
          settled = true;
          global.clearTimeout(timer);
          this._emit('rosterUpdated', this.getRoomSummary());
          resolve(this.getRoomSummary());
        });

        peer.on('error', (err) => {
          if (!settled) {
            settled = true;
            global.clearTimeout(timer);
            const msg =
              err && err.type === 'unavailable-id'
                ? '该房间号已被占用，请换一个房间号'
                : `创建房间失败：${err ? err.message || err.type : '网络异常'}`;
            this.disconnect();
            reject(new Error(msg));
          } else {
            this._emit('statusMessage', `网络提示：${err.type || err.message}`);
          }
        });

        peer.on('connection', (conn) => this._handleIncomingGuest(conn));
      });
    }

    _handleIncomingGuest(conn) {
      let authed = false;

      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;

        if (!authed) {
          if (msg.type !== 'join') return;
          if (String(msg.password || '') !== this.password) {
            conn.send({ type: 'rejected', reason: '房间密码错误，请核对后重试' });
            setTimeout(() => conn.close(), 200);
            return;
          }
          if (this.started) {
            conn.send({ type: 'rejected', reason: '牌局已经开始，暂不支持中途入座' });
            setTimeout(() => conn.close(), 200);
            return;
          }
          if (this.roster.length >= this.maxSeats) {
            conn.send({ type: 'rejected', reason: '该房间人数已满' });
            setTimeout(() => conn.close(), 200);
            return;
          }

          authed = true;
          const used = new Set(this.roster.map((r) => r.seat));
          let seat = 1;
          while (used.has(seat) && seat < this.maxSeats) seat++;

          const name = String(msg.name || `牌友${seat}`).trim().slice(0, 12);
          this.guests.set(conn.peer, { conn, seat, name });
          this.roster.push({ seat, name, isHost: false });
          this.roster.sort((a, b) => a.seat - b.seat);

          conn.send({
            type: 'joined',
            seat,
            roomSummary: this.getRoomSummary(),
          });
          this._broadcastRoster();
          return;
        }

        const guest = this.guests.get(conn.peer);
        if (!guest) return;

        if (msg.type === 'action') {
          this._emit('guestAction', { seat: guest.seat, action: msg.action });
        } else if (msg.type === 'rebuy') {
          this._emit('guestRebuy', { seat: guest.seat, amount: msg.amount });
        }
      });

      conn.on('close', () => {
        const guest = this.guests.get(conn.peer);
        if (!guest) return;
        this.guests.delete(conn.peer);
        this.roster = this.roster.filter((r) => r.seat !== guest.seat);
        this._broadcastRoster();
        this._emit('guestDisconnected', { seat: guest.seat, name: guest.name });
      });
    }

    _broadcastRoster() {
      const summary = this.getRoomSummary();
      this._emit('rosterUpdated', summary);
      for (const g of this.guests.values()) {
        try {
          g.conn.send({ type: 'roster', roomSummary: summary });
        } catch (_) {}
      }
    }

    getRoomSummary() {
      return {
        role: this.role,
        roomCode: this.roomCode,
        maxSeats: this.maxSeats,
        aiDiff: this.aiDiff,
        mySeat: this.mySeat,
        started: this.started,
        roster: this.roster.slice(),
      };
    }

    broadcastEngineViews(engine, soundEvent = null, feedEvent = null) {
      if (this.role !== 'host' || !engine) return;
      for (const g of this.guests.values()) {
        try {
          g.conn.send({
            type: 'state',
            view: engine.getViewForSeat(g.seat),
            soundEvent,
            feedEvent,
          });
        } catch (_) {}
      }
    }

    async joinRoom({ roomCode, password, nickname }) {
      const code = String(roomCode || '').trim();
      const pass = String(password || '').trim();
      if (!code) throw new Error('请输入房间号');
      if (!pass) throw new Error('请输入房间密码');

      this.disconnect();
      const Peer = await loadPeerJS();

      this.role = 'guest';
      this.roomCode = code;
      this.password = pass;
      this.myName = (nickname || '牌友').trim().slice(0, 12);

      const hostPeerId = roomCodeToPeerId(code);

      return new Promise((resolve, reject) => {
        const peer = new Peer({ debug: 0 });
        this.peer = peer;
        let settled = false;

        const timer = global.setTimeout(() => {
          if (!settled) {
            settled = true;
            this.disconnect();
            reject(new Error('连接房间超时：请确认房主在线且房间号正确'));
          }
        }, 12000);

        peer.on('open', () => {
          const conn = peer.connect(hostPeerId, { reliable: true });
          this.hostConn = conn;

          conn.on('open', () => {
            conn.send({ type: 'join', name: this.myName, password: this.password });
          });

          conn.on('data', (msg) => {
            if (!msg || typeof msg !== 'object') return;
            if (msg.type === 'rejected') {
              if (!settled) {
                settled = true;
                global.clearTimeout(timer);
                this.disconnect();
                reject(new Error(msg.reason || '入座被拒绝'));
              }
              return;
            }
            if (msg.type === 'joined') {
              this.mySeat = msg.seat;
              this.roster = msg.roomSummary.roster;
              this.maxSeats = msg.roomSummary.maxSeats;
              this.aiDiff = msg.roomSummary.aiDiff;
              if (!settled) {
                settled = true;
                global.clearTimeout(timer);
                this._emit('rosterUpdated', this.getRoomSummary());
                resolve(this.getRoomSummary());
              }
              return;
            }
            if (msg.type === 'roster') {
              this.roster = msg.roomSummary.roster;
              this.maxSeats = msg.roomSummary.maxSeats;
              this._emit('rosterUpdated', this.getRoomSummary());
            } else if (msg.type === 'state') {
              this.started = true;
              this._emit('remoteState', { view: msg.view, soundEvent: msg.soundEvent, feedEvent: msg.feedEvent });
            }
          });

          conn.on('close', () => {
            if (!settled) {
              settled = true;
              global.clearTimeout(timer);
              this.disconnect();
              reject(new Error('连接已断开'));
            } else {
              this._emit('hostDisconnected');
            }
          });
        });

        peer.on('error', (err) => {
          if (!settled) {
            settled = true;
            global.clearTimeout(timer);
            const msg =
              err && err.type === 'peer-unavailable'
                ? '未找到该房间号，请确认房主已创建房间'
                : `加入房间失败：${err ? err.message || err.type : '网络异常'}`;
            this.disconnect();
            reject(new Error(msg));
          }
        });
      });
    }

    sendGuestAction(action) {
      if (this.role === 'guest' && this.hostConn && this.hostConn.open) {
        this.hostConn.send({ type: 'action', action });
      }
    }

    sendGuestRebuy(amount) {
      if (this.role === 'guest' && this.hostConn && this.hostConn.open) {
        this.hostConn.send({ type: 'rebuy', amount });
      }
    }
  }

  VH.OnlineRoomManager = OnlineRoomManager;
})(typeof window !== 'undefined' ? window : globalThis);
