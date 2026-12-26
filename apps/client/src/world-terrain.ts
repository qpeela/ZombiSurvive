import {
    burner,
    farmstead,
    fireTower,
    foresterHouse,
    forestSpring,
    freightStation,
    fridge,
    garden,
    groceryCrate,
    groceryStore,
    medicalOutpost,
    rainBarrel,
    sawmill,
    sleepingBag,
    workbench,
    workshopBench,
    workshopCanopy,
    workshopCrate,
    workshopDoor,
    workshopTap,
    workshopWindow,
    worldLandmarks,
} from '@zombi-survive/content';
import type {
    BaseWalls,
    WorkshopState,
    WorldChunk,
    WorldObstacle,
    WorldPosition,
} from '@zombi-survive/domain';
import { worldObstacles } from '@zombi-survive/simulation';
import { loadWorldChunks } from '@zombi-survive/worldgen';
import type { GameObjects, Scene } from 'phaser';

import { drawForestTrail } from './forest-spring.js';
import { drawForesterHouse } from './forester-house.js';
import { drawFreightStation } from './freight-station.js';
import { drawLandmarkFloor } from './landmark-floor.js';

const pixelsPerMeter = 24;
const forestTrails = [
    [...forestSpring.trail, ...farmstead.trail],
    sawmill.trail,
    fireTower.fromSawmill,
    fireTower.fromFarmstead,
    fireTower.approach,
    [foresterHouse.fork, foresterHouse.clearing],
];
const chunkId = (chunk: WorldChunk): string => `${String(chunk.chunkX)},${String(chunk.chunkY)}`;
const chunkMetadata = (chunk: WorldChunk) => ({
    seed: chunk.seed,
    generatorVersion: chunk.generatorVersion,
    chunkX: chunk.chunkX,
    chunkY: chunk.chunkY,
    terrainTileCount: chunk.terrain.length,
});

/** Owns only the local visible neighbourhood and its Phaser resources. */
export class WorldTerrain {
    obstacles: readonly WorldObstacle[] = [];
    private workshop: WorkshopState | undefined;
    private wallSignature = '';
    private chunks: readonly WorldChunk[] = [];
    private readonly labels = new Map<string, GameObjects.Text[]>();
    private readonly graphics = new Map<string, GameObjects.Graphics>();
    private readonly scene: Scene;

    constructor(scene: Scene) {
        this.scene = scene;
    }

    update(position: WorldPosition | null, workshop?: WorkshopState, baseWalls?: BaseWalls): void {
        const chunks = loadWorldChunks({
            positions: position === null ? [] : [position],
            previousChunks: this.chunks,
        });

        const workshopChanged =
            workshop?.burnerFuel !== this.workshop?.burnerFuel ||
            workshop?.doorRevision !== this.workshop?.doorRevision ||
            workshop?.doorHealth !== this.workshop?.doorHealth ||
            workshop?.barricadeHealth !== this.workshop?.barricadeHealth ||
            workshop?.curtainClosed !== this.workshop?.curtainClosed ||
            workshop?.windowOpen !== this.workshop?.windowOpen;
        this.workshop = workshop;
        const signature =
            baseWalls === undefined
                ? ''
                : [baseWalls.siteId, baseWalls.gate?.isOpen, ...baseWalls.sectionIds].join(',');
        if (chunks === this.chunks && !workshopChanged && signature === this.wallSignature) {
            this.updateVisibility(position);
            return;
        }

        const retained = new Set(chunks.map(chunkId));

        for (const [id, graphics] of this.graphics) {
            if (!retained.has(id) || (workshopChanged && id === '-1,0')) {
                graphics.destroy();
                this.graphics.delete(id);
                for (const label of this.labels.get(id) ?? []) label.destroy();
                this.labels.delete(id);
            }
        }

        for (const chunk of chunks) {
            const id = chunkId(chunk);

            if (!this.graphics.has(id)) {
                this.graphics.set(id, this.drawChunk(chunk));
            }
        }

        this.chunks = chunks;
        this.wallSignature = signature;
        this.obstacles = worldObstacles(chunks, workshop, baseWalls);
        const canvas = this.scene.game.canvas;
        canvas.dataset['worldChunks'] = JSON.stringify(chunks.map(chunkMetadata));
        canvas.dataset['obstacles'] = JSON.stringify(this.obstacles);
        const center = chunks.find(chunk => {
            if (position === null) {
                return false;
            }

            const isInsideX =
                position.xMeters >= chunk.minXMeters &&
                position.xMeters < chunk.minXMeters + chunk.sizeMeters;
            const isInsideY =
                position.yMeters >= chunk.minYMeters &&
                position.yMeters < chunk.minYMeters + chunk.sizeMeters;

            return isInsideX && isInsideY;
        });

        if (center === undefined) {
            delete canvas.dataset['worldChunk'];
        } else {
            canvas.dataset['worldChunk'] = JSON.stringify(chunkMetadata(center));
        }

        this.updateVisibility(position);
    }

    contains(position: WorldPosition): boolean {
        return this.chunks.some(chunk => {
            const isInsideX =
                position.xMeters >= chunk.minXMeters &&
                position.xMeters < chunk.minXMeters + chunk.sizeMeters;
            const isInsideY =
                position.yMeters >= chunk.minYMeters &&
                position.yMeters < chunk.minYMeters + chunk.sizeMeters;
            return isInsideX && isInsideY;
        });
    }

    destroy(): void {
        this.update(null);
    }

    private updateVisibility(position: WorldPosition | null): void {
        if (position === null) {
            // Phaser may have shut down CameraManager before the scene's cleanup callback.
            this.scene.game.canvas.dataset['visibleWorldChunkCount'] = '0';

            return;
        }

        const camera = this.scene.cameras.main;
        const halfWidthMeters = camera.width / (2 * pixelsPerMeter * camera.zoom);
        const halfHeightMeters = camera.height / (2 * pixelsPerMeter * camera.zoom);

        for (const chunk of this.chunks) {
            const isInsideX =
                chunk.minXMeters <= position.xMeters + halfWidthMeters &&
                chunk.minXMeters + chunk.sizeMeters >= position.xMeters - halfWidthMeters;
            const isInsideY =
                chunk.minYMeters <= position.yMeters + halfHeightMeters &&
                chunk.minYMeters + chunk.sizeMeters >= position.yMeters - halfHeightMeters;
            const isInView = isInsideX && isInsideY;
            // Graphics replays its command buffer every frame, even outside the viewport.
            this.graphics.get(chunkId(chunk))?.setVisible(isInView);
            for (const label of this.labels.get(chunkId(chunk)) ?? []) label.setVisible(isInView);
        }

        this.scene.game.canvas.dataset['visibleWorldChunkCount'] = String(
            [...this.graphics.values()].filter(graphics => graphics.visible).length,
        );
    }

    private drawLabel({
        chunk,
        x,
        y,
        name,
    }: {
        readonly chunk: WorldChunk;
        readonly x: number;
        readonly y: number;
        readonly name: string;
    }): void {
        const label = this.scene.add
            .text(x, y, name, {
                fontFamily: 'monospace',
                fontSize: '12px',
                color: '#e8dcb8',
                backgroundColor: '#202b25',
            })
            .setOrigin(0.5)
            .setDepth(-1);
        const id = chunkId(chunk);
        const labels = this.labels.get(id) ?? [];
        labels.push(label);
        this.labels.set(id, labels);
    }

    private drawChunk(chunk: WorldChunk): GameObjects.Graphics {
        const graphics = this.scene.add.graphics().setDepth(-1);
        const terrainColors = { grass: 0x23372a, dirt: 0x3d392b, gravel: 0x38413b };
        const tilePixels = chunk.tileSizeMeters * pixelsPerMeter;

        for (const tile of chunk.terrain) {
            const x = 480 + tile.xMeters * pixelsPerMeter;
            const y = 270 + tile.yMeters * pixelsPerMeter;
            graphics.fillStyle(terrainColors[tile.kind]).fillRect(x, y, tilePixels, tilePixels);
            graphics.fillStyle(0x718065, 0.25).fillRect(x + 8, y + 12, 3, 3);
            graphics.fillStyle(0x101c15, 0.3).fillRect(x + 30, y + 32, 6, 2);
        }

        graphics
            .lineStyle(2, 0x7a8962, 0.6)
            .strokeRect(
                480 + chunk.minXMeters * pixelsPerMeter,
                270 + chunk.minYMeters * pixelsPerMeter,
                chunk.sizeMeters * pixelsPerMeter,
                chunk.sizeMeters * pixelsPerMeter,
            );

        for (const trail of forestTrails) {
            drawForestTrail({ graphics, chunk, pixelsPerMeter, trail });
        }

        const isHouseChunk =
            chunk.chunkX === foresterHouse.chunkX && chunk.chunkY === foresterHouse.chunkY;
        if (isHouseChunk) drawForesterHouse(graphics, pixelsPerMeter);

        const isStationChunk =
            chunk.chunkX === freightStation.chunkX && chunk.chunkY === freightStation.chunkY;
        if (isStationChunk) drawFreightStation(graphics, pixelsPerMeter);

        const isOutpost =
            chunk.chunkX === medicalOutpost.chunkX && chunk.chunkY === medicalOutpost.chunkY;
        if (isOutpost) {
            const { floor, entrance } = medicalOutpost;
            const x = 480 + floor.minXMeters * pixelsPerMeter;
            const y = 270 + floor.minYMeters * pixelsPerMeter;
            // A tiled floor, broken roof and medical cross distinguish these existing ruins.
            graphics
                .fillStyle(0x77776a)
                .fillRect(
                    x,
                    y,
                    floor.widthMeters * pixelsPerMeter,
                    floor.heightMeters * pixelsPerMeter,
                );
            graphics.lineStyle(1, 0x454c42, 0.8);
            for (let index = 0; index <= 8; index++) {
                graphics.lineBetween(
                    x + index * pixelsPerMeter,
                    y,
                    x + index * pixelsPerMeter,
                    y + 8.5 * pixelsPerMeter,
                );
                graphics.lineBetween(
                    x,
                    y + index * pixelsPerMeter,
                    x + 8.5 * pixelsPerMeter,
                    y + index * pixelsPerMeter,
                );
            }
            graphics.fillStyle(0x465147).fillTriangle(x, y, x + 90, y, x, y + 45);
            graphics.fillStyle(0xd5d0ae).fillRect(x + 105, y + 20, 58, 48);
            graphics
                .fillStyle(0x943e36)
                .fillRect(x + 128, y + 26, 12, 36)
                .fillRect(x + 116, y + 38, 36, 12);
            const entranceX = 480 + entrance.xMeters * pixelsPerMeter;
            const entranceY = 270 + entrance.yMeters * pixelsPerMeter;
            graphics
                .lineStyle(3, 0xdfc584)
                .lineBetween(entranceX, entranceY, entranceX, entranceY - 20);
            graphics.lineBetween(entranceX, entranceY - 20, entranceX - 7, entranceY - 13);
            graphics.lineBetween(entranceX, entranceY - 20, entranceX + 7, entranceY - 13);
            this.drawLabel({ chunk, x: x + 100, y: y - 18, name: 'Заброшенный медпункт' });
        }

        const landmarks = worldLandmarks.filter(site => {
            const isSameColumn = site.chunkX === chunk.chunkX;
            const isSameRow = site.chunkY === chunk.chunkY;

            return isSameColumn && isSameRow;
        });

        for (const landmark of landmarks) {
            const { floor, entrance } = landmark;
            const x = 480 + floor.minXMeters * pixelsPerMeter;
            const y = 270 + floor.minYMeters * pixelsPerMeter;
            drawLandmarkFloor({
                graphics,
                landmark,
                x,
                y,
                width: floor.widthMeters * pixelsPerMeter,
                height: floor.heightMeters * pixelsPerMeter,
                entranceX: 480 + entrance.xMeters * pixelsPerMeter,
            });
            if (landmark.id === 'repair-workshop') {
                const canopyX = 480 + workshopCanopy.minXMeters * pixelsPerMeter;
                const canopyY = 270 + workshopCanopy.minYMeters * pixelsPerMeter;
                const canopyWidth =
                    (workshopCanopy.maxXMeters - workshopCanopy.minXMeters) * pixelsPerMeter;
                const canopyHeight =
                    (workshopCanopy.maxYMeters - workshopCanopy.minYMeters) * pixelsPerMeter;
                graphics
                    .fillStyle(0x253c40)
                    .fillRect(canopyX, canopyY, canopyWidth, canopyHeight)
                    .lineStyle(2, 0x759b94)
                    .strokeRect(canopyX, canopyY, canopyWidth, canopyHeight)
                    .lineBetween(canopyX, canopyY + 7, canopyX + canopyWidth, canopyY + 7);
                const stoveX = 480 + burner.position.xMeters * pixelsPerMeter;
                const stoveY = 270 + burner.position.yMeters * pixelsPerMeter;
                graphics
                    .fillStyle(0x282c29)
                    .fillRect(stoveX - 20, stoveY - 16, 40, 32)
                    .fillStyle(0xb46a3f)
                    .fillRect(stoveX - 18, stoveY - 14, 36, 28)
                    .fillStyle(0x433d36)
                    .fillCircle(stoveX, stoveY, 12)
                    .lineStyle(3, 0xe5bd73)
                    .strokeCircle(stoveX, stoveY, 8)
                    .fillStyle(0x302d28)
                    .fillRect(stoveX - 16, stoveY - 2, 32, 4)
                    .fillRect(stoveX - 2, stoveY - 13, 4, 26);
                this.drawLabel({
                    chunk,
                    x: stoveX,
                    y: stoveY + 26,
                    name: this.workshop?.burnerFuel === 0 ? 'Горелка · пуста' : 'Горелка · 1 заряд',
                });
                const workX = 480 + workbench.position.xMeters * pixelsPerMeter;
                const workY = 270 + workbench.position.yMeters * pixelsPerMeter;
                graphics
                    .fillStyle(0x272b2c)
                    .fillRect(workX - 20, workY - 12, 40, 26)
                    .fillStyle(0x905e3e)
                    .fillRect(workX - 18, workY - 10, 36, 20)
                    .fillStyle(0xd19a5e)
                    .fillRect(workX - 18, workY - 10, 36, 3)
                    .fillStyle(0x542f1d)
                    .fillRect(workX - 10, workY - 4, 3, 12)
                    .fillStyle(0xb4c7cd)
                    .fillRect(workX - 14, workY - 6, 11, 5)
                    .fillStyle(0x37536b)
                    .fillRect(workX + 8, workY + 1, 8, 11)
                    .fillStyle(0x93a4aa)
                    .fillRect(workX + 6, workY + 3, 12, 3);
                const bedX = 480 + sleepingBag.position.xMeters * pixelsPerMeter;
                const bedY = 270 + sleepingBag.position.yMeters * pixelsPerMeter;
                graphics
                    .fillStyle(0x252c22)
                    .fillRoundedRect(bedX - 12, bedY - 23, 24, 46, 6)
                    .fillStyle(0x78844d)
                    .fillRoundedRect(bedX - 10, bedY - 21, 20, 42, 5)
                    .fillStyle(0xd0c399)
                    .fillRect(bedX - 8, bedY - 18, 16, 8)
                    .lineStyle(2, 0x535f3c);
                for (let fold = -6; fold < 20; fold += 6)
                    graphics.lineBetween(bedX - 9, bedY + fold, bedX + 9, bedY + fold);
                const benchX = 480 + workshopBench.position.xMeters * pixelsPerMeter;
                const benchY = 270 + workshopBench.position.yMeters * pixelsPerMeter;
                graphics
                    .fillStyle(0x313a31)
                    .fillRect(benchX - 16, benchY - 8, 32, 16)
                    .fillStyle(0xb28258)
                    .fillRect(benchX - 14, benchY - 6, 28, 12)
                    .lineStyle(2, 0x624d3b)
                    .lineBetween(benchX - 14, benchY, benchX + 14, benchY);
                const barrelX = 480 + rainBarrel.position.xMeters * pixelsPerMeter;
                const barrelY = 270 + rainBarrel.position.yMeters * pixelsPerMeter;
                graphics
                    .fillStyle(0x1d343c)
                    .fillRect(barrelX - 11, barrelY - 11, 22, 25)
                    .fillStyle(0x3c7886)
                    .fillRect(barrelX - 9, barrelY - 7, 18, 19)
                    .fillStyle(0x8db7bb)
                    .fillEllipse(barrelX, barrelY - 7, 22, 10)
                    .fillStyle(0x193b4a)
                    .fillEllipse(barrelX, barrelY - 7, 17, 6)
                    .fillStyle(0x75b5c5)
                    .fillRect(barrelX - 6, barrelY - 8, 8, 2)
                    .fillStyle(0x293f47)
                    .fillRect(barrelX - 10, barrelY + 3, 20, 3);
                const tapX = 480 + workshopTap.position.xMeters * pixelsPerMeter;
                const tapY = 270 + workshopTap.position.yMeters * pixelsPerMeter;
                graphics
                    .fillStyle(0x26373c)
                    .fillRect(tapX - 10, tapY - 8, 20, 18)
                    .fillStyle(0x97b1b8)
                    .fillRect(tapX - 6, tapY - 4, 5, 12)
                    .fillRect(tapX - 6, tapY - 5, 13, 4)
                    .fillRect(tapX + 4, tapY - 2, 3, 4)
                    .fillStyle(0x3e95c0)
                    .fillRect(tapX - 9, tapY - 9, 11, 3)
                    .fillStyle(0x88e0fb)
                    .fillRect(tapX + 4, tapY + 5, 3, 4);
            }

            if (landmark.id === 'east-home') {
                const bedX = 480 + garden.position.xMeters * pixelsPerMeter;
                const bedY = 270 + garden.position.yMeters * pixelsPerMeter;
                graphics
                    .fillStyle(0x9c7450)
                    .fillRect(bedX - 42, bedY - 21, 84, 42)
                    .fillStyle(0x483325)
                    .fillRect(bedX - 38, bedY - 17, 76, 34);
                for (const offset of [-11, 0, 11])
                    graphics.fillStyle(0x694730).fillRect(bedX - 35, bedY + offset - 3, 70, 6);
                this.drawLabel({ chunk, x: bedX, y: bedY + 31, name: 'Грядка' });
                const start = forestSpring.trail[0];
                this.drawLabel({
                    chunk,
                    x: 480 + start.xMeters * pixelsPerMeter - 52,
                    y: 270 + start.yMeters * pixelsPerMeter + 12,
                    name: 'К роднику ↘',
                });
            }

            if (landmark.id === 'west-home') {
                const left = 480 + fridge.position.xMeters * pixelsPerMeter - 15;
                const top = 270 + fridge.position.yMeters * pixelsPerMeter - 20;
                graphics
                    .fillStyle(0x263839)
                    .fillRect(left - 3, top - 2, 36, 46)
                    .fillStyle(0xc0ccc3)
                    .fillRect(left, top, 30, 40)
                    .fillStyle(0x4c6768)
                    .fillRect(left, top + 14, 30, 3)
                    .fillRect(left + 4, top + 22, 3, 13)
                    .fillStyle(0x63cbd7)
                    .fillRect(left + 20, top + 4, 6, 6);
            }

            if (landmark.id === 'repair-workshop' || landmark.id === groceryStore.id) {
                const crate = landmark.id === groceryStore.id ? groceryCrate : workshopCrate;
                const crateX = 480 + crate.position.xMeters * pixelsPerMeter;
                const crateY = 270 + crate.position.yMeters * pixelsPerMeter;
                graphics
                    .fillStyle(0x30281e)
                    .fillRect(crateX - 13, crateY - 11, 26, 22)
                    .fillStyle(0xa1834e)
                    .fillRect(crateX - 11, crateY - 9, 22, 15)
                    .lineStyle(2, 0x665138)
                    .lineBetween(crateX - 6, crateY - 9, crateX - 6, crateY + 6)
                    .lineBetween(crateX + 6, crateY - 9, crateX + 6, crateY + 6)
                    .fillStyle(0xd1c4a1)
                    .fillRect(crateX - 3, crateY + 4, 6, 4);
            }
            const isFarmstead = landmark.id === 'farmstead';
            this.drawLabel({
                chunk,
                x: isFarmstead
                    ? 480 + entrance.xMeters * pixelsPerMeter
                    : x + (floor.widthMeters * pixelsPerMeter) / 2,
                y: y - (isFarmstead ? 32 : 22),
                name: landmark.name,
            });
        }

        if (chunkId(chunk) === '-1,0' && this.workshop !== undefined) {
            const centerX = 480 + workshopWindow.position.xMeters * pixelsPerMeter;
            const centerY = 270 + workshopWindow.position.yMeters * pixelsPerMeter;
            graphics
                .fillStyle(0x302a22)
                .fillRect(centerX - 24, centerY - 6, 48, 12)
                .fillStyle(0xb78d63)
                .fillRect(centerX - 24, centerY + 3, 48, 3);
            const paneWidth = this.workshop.windowOpen ? 8 : 44;
            graphics
                .fillStyle(0x5192a4)
                .fillRect(centerX - 22, centerY - 4, paneWidth, 6)
                .lineStyle(2, 0xbcf4f3)
                .lineBetween(centerX - 22, centerY - 4, centerX - 22 + paneWidth, centerY - 4)
                .lineBetween(centerX - 21, centerY + 1, centerX - 17, centerY - 3);

            const folds = this.workshop.curtainClosed === true ? 6 : 1;
            for (const side of [-1, 1]) {
                for (let fold = 0; fold < folds; fold++) {
                    const foldX = centerX + side * (22 - fold * 4) - 2;
                    graphics
                        .fillStyle(0x632f36)
                        .fillRect(foldX, centerY - 8, 4, 12)
                        .fillStyle(0xb46754)
                        .fillRect(foldX, centerY - 8, 2, 10);
                }
            }

            const { obstacle, position } = workshopDoor;
            const left = 480 + obstacle.minXMeters * pixelsPerMeter;
            const top = 270 + position.yMeters * pixelsPerMeter - 5;
            const width = (obstacle.maxXMeters - obstacle.minXMeters) * pixelsPerMeter;
            const panelWidth = this.workshop.doorOpen ? 8 : width;
            graphics
                .fillStyle(0x302a22)
                .fillRect(left - 3, top - 2, 6, 14)
                .fillRect(left + width - 3, top - 2, 6, 14);
            if (this.workshop.doorHealth === 0) {
                graphics
                    .fillStyle(0x794729)
                    .fillRect(left + 3, top + 7, 11, 4)
                    .fillRect(left + width - 14, top, 10, 5);
            } else {
                graphics
                    .fillStyle(0x985938)
                    .fillRect(left, top, panelWidth, 10)
                    .lineStyle(2, 0xdfa76d)
                    .lineBetween(left, top, left + panelWidth, top)
                    .fillStyle(0xffda83)
                    .fillCircle(left + panelWidth - 5, top + 5, 2);
                if (!this.workshop.doorOpen) {
                    if ((this.workshop.barricadeHealth ?? 0) > 0) {
                        graphics
                            .lineStyle(5, 0xd7b477)
                            .lineBetween(left - 4, top - 3, left + width + 4, top + 13)
                            .lineBetween(left - 4, top + 13, left + width + 4, top - 3);
                        for (const offset of [2, width - 2]) {
                            graphics
                                .fillStyle(0x41342d)
                                .fillCircle(left + offset, top, 2)
                                .fillCircle(left + offset, top + 10, 2);
                        }
                    }

                    for (
                        let strike = 1;
                        strike <= workshopDoor.maxHealth - this.workshop.doorHealth;
                        strike++
                    ) {
                        const crack = left + (width * strike) / workshopDoor.maxHealth;
                        graphics
                            .lineStyle(2, 0x391f19)
                            .lineBetween(crack, top, crack - 4, top + 6)
                            .lineBetween(crack - 4, top + 6, crack + 1, top + 9);
                    }
                }
            }
        }

        for (const obstacle of chunk.obstacles) {
            const x = 480 + obstacle.minXMeters * pixelsPerMeter;
            const y = 270 + obstacle.minYMeters * pixelsPerMeter;
            const width = (obstacle.maxXMeters - obstacle.minXMeters) * pixelsPerMeter;
            const height = (obstacle.maxYMeters - obstacle.minYMeters) * pixelsPerMeter;
            graphics
                .fillStyle(0x465147)
                .fillRect(x, y, width, height)
                .lineStyle(2, 0x879779)
                .strokeRect(x, y, width, height)
                .lineStyle(2, 0x253529)
                .lineBetween(x + 3, y + height - 3, x + width - 3, y + height - 3);
        }

        return graphics;
    }
}
