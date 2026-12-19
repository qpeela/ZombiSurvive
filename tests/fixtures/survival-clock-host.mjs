import { LocalWorldRoom } from '../../apps/server/dist/local-world-room.js';

// Run the real fixed steps, including combat, weather and deferred SQLite commits.
// During long stationary waits only the last tick needs to reach the renderer.
const onCreate = LocalWorldRoom.prototype.onCreate;
LocalWorldRoom.prototype.onCreate = function (options) {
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
            untilMs = message.worldTimeMs;
            fastForward();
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
    }
};
await import('../../apps/server/dist/main.js');
