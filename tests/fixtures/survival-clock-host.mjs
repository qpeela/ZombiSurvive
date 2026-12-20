import { LocalWorldRoom } from '../../apps/server/dist/local-world-room.js';

// Run the real fixed steps, including combat, weather and deferred SQLite commits.
// During long stationary waits only the last tick needs to reach the renderer.
const onCreate = LocalWorldRoom.prototype.onCreate;
LocalWorldRoom.prototype.onCreate = function (options) {
    // IPC and the browser socket can arrive in either order. For step-by-step routes
    // wait for the real command to reach its normal handler before advancing the clock.
    const received = new Map();
    let resume;
    if (process.env.SURVIVAL_STEPPED === '1') {
        const register = this.onMessage.bind(this);
        this.onMessage = (type, handle) =>
            register(type, (client, value) => {
                const result = handle(client, value);
                received.set(type, value);
                resume?.();
                return result;
            });
    }
    const setTimestep = this.setTimestep;
    this.setTimestep = (update, interval) => {
        let held = process.env.SURVIVAL_HELD === '1';
        let untilMs = null;
        const fastForward = () => {
            if (this.isStopping || untilMs === null) return;
            for (let count = 0; count < 120 && this.pendingStep === null; count++) {
                if (this.worldTimeMs >= untilMs) {
                    untilMs = null;
                    return;
                }
                update(interval);
            }
            setImmediate(fastForward);
        };
        process.on('message', message => {
            if (message?.type === 'hold') {
                held = message.held;
                this.pendingStep?.();
                process.send({ type: 'clock', worldTimeMs: this.worldTimeMs, needs: this.needs });
                return;
            }
            if (
                message?.type !== 'until' ||
                !Number.isSafeInteger(message.worldTimeMs) ||
                message.worldTimeMs <= this.worldTimeMs ||
                message.worldTimeMs > 168 * 3_600_000 ||
                untilMs !== null ||
                this.clients.length !== 1
            )
                throw new Error('Invalid survival wait');
            const { after, target } = message;
            resume = () => {
                if (after && !received.has(after)) return;
                if (target) {
                    const { xMeters, yMeters } = received.get(after).target;
                    if (Math.hypot(xMeters - target.xMeters, yMeters - target.yMeters) > 0.1)
                        return;
                }

                resume = undefined;
                received.clear();
                untilMs = message.worldTimeMs;
                fastForward();
            };
            resume();
        });
        const onJoin = this.onJoin.bind(this);
        this.onJoin = (client, ...args) => {
            const send = client.send.bind(client);
            client.send = (...values) => {
                if (untilMs === null || this.worldTimeMs >= untilMs) return send(...values);
            };
            return onJoin(client, ...args);
        };
        // The week-long route runs the same 50 ms steps closer together between waits.
        return setTimestep.call(
            this,
            () => {
                if (!held && untilMs === null) update(interval);
            },
            process.env.SURVIVAL_FAST === '1' ? interval / 4 : interval,
        );
    };
    try {
        const result = onCreate.call(this, options);
        // A reproducible bleeding injury on one area, without a bite or infection.
        if (process.env.SURVIVAL_WOUND === '1') this.combat.roll = () => 0.2;
        return result;
    } finally {
        delete this.setTimestep;
        if (process.env.SURVIVAL_STEPPED === '1') delete this.onMessage;
    }
};
await import('../../apps/server/dist/main.js');
