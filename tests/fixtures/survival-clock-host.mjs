import { LocalWorldRoom } from '../../apps/server/dist/local-world-room.js';

const distance = (a, b) => Math.hypot(a.xMeters - b.xMeters, a.yMeters - b.yMeters);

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
        const fastForward = done => {
            if (this.isStopping || untilMs === null) return;
            for (let count = 0; count < 120 && this.pendingStep === null; count++) {
                if (this.worldTimeMs >= untilMs) {
                    untilMs = null;
                    done();
                    return;
                }
                update(interval);
            }
            setImmediate(fastForward, done);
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
            const { after, target, worldTimeMs } = message;
            const advance = () => {
                if (after && !received.has(after)) return;
                if (target && distance(received.get(after).target, target) >= 1e-6) return;

                resume = undefined;
                received.clear();
                // One browser target lasts ten ticks. Wait for a real renewal over
                // the socket instead of polling the DOM after each batch.
                untilMs = target
                    ? Math.min(this.worldTimeMs + 10 * 3000, worldTimeMs)
                    : worldTimeMs;
                fastForward(() => {
                    if (!target || this.worldTimeMs >= worldTimeMs) return;
                    if (distance(this.movement.soloPosition(), target) < 1e-6) return;
                    resume = advance;
                    resume();
                });
            };
            resume = advance;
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
