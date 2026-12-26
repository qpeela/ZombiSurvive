import {
    type BaseSite,
    baseSites,
    deadwood,
    farmstead,
    fireTower,
    forestSpring,
    groceryStore,
    medicalOutpost,
    pickupSettings,
    residentialStreet,
    sawmill,
    workshopHearth,
    worldGenerationSettings,
    worldLandmarks,
} from '@zombi-survive/content';
import type { WorldChunk, WorldPosition } from '@zombi-survive/domain';
import type { MovementSnapshot } from '@zombi-survive/protocol';
import { generateWorldChunk } from '@zombi-survive/worldgen';

import { createHikeBearing, type HikeChoice } from './hike-bearing';
import { describeHomeDirection, describeTowerDirection } from './map-direction';
import { createMapMarkerControls } from './map-markers';
import { createMapStorage, type MapMarker } from './map-storage';

const { chunkSizeMeters, generatorVersion, initialSeed: seed } = worldGenerationSettings;
const chunkCoordinate = (meters: number): number =>
    Math.floor((meters + chunkSizeMeters / 2) / chunkSizeMeters);
const chunkId = (chunkX: number, chunkY: number): string => `${String(chunkX)},${String(chunkY)}`;
const mapChunkId = ({ xMeters, yMeters }: WorldPosition): string =>
    chunkId(chunkCoordinate(xMeters), chunkCoordinate(yMeters));
// Keep visited places in exploration history even after a move. They are not live fire indicators.
const yards = baseSites.flatMap(({ id, stonePile, yardHearth, potatoBed, roofRain }) => {
    const where = id === 'sawmill-site' ? 'у лесопилки' : 'у хутора';

    return [
        {
            id: stonePile.item.itemId,
            name: `Россыпь камней ${where}`,
            position: stonePile.position,
        },
        { ...yardHearth, name: `Место для очага ${where}` },
        { ...potatoBed, name: `Место для грядки ${where}` },
        { ...roofRain, name: `Место для водостока ${where}` },
    ];
});
const pointSites = [
    deadwood,
    sawmill,
    workshopHearth,
    forestSpring,
    fireTower,
    ...fireTower.destinations,
    ...baseSites,
    ...yards,
].map(site => ({
    id: site.id,
    name: site.name,
    chunkX: chunkCoordinate(site.position.xMeters),
    chunkY: chunkCoordinate(site.position.yMeters),
    floor:
        'floor' in site
            ? site.floor
            : {
                  minXMeters: site.position.xMeters - pickupSettings.rangeMeters,
                  minYMeters: site.position.yMeters - pickupSettings.rangeMeters,
                  widthMeters: 2 * pickupSettings.rangeMeters,
                  heightMeters: 2 * pickupSettings.rangeMeters,
              },
}));
const entrySites = [groceryStore, farmstead, ...residentialStreet, ...pointSites];
const mapLandmarks = [...worldLandmarks, ...pointSites];
const isInside = (
    { xMeters, yMeters }: WorldPosition,
    site: (typeof entrySites)[number],
): boolean => {
    const { minXMeters, minYMeters, widthMeters, heightMeters } = site.floor;
    const insideX = xMeters >= minXMeters && xMeters < minXMeters + widthMeters;
    const insideY = yMeters >= minYMeters && yMeters < minYMeters + heightMeters;

    return insideX && insideY;
};
const terrainColors = { grass: '#34523e', dirt: '#5f5439', gravel: '#758373' };
const panDirections = new Map<string, readonly [number, number]>([
    ['ArrowUp', [0, -1]],
    ['ArrowDown', [0, 1]],
    ['ArrowLeft', [-1, 0]],
    ['ArrowRight', [1, 0]],
]);

export const createVisitedMap = ({
    viewport,
    coordinates,
    landmarks,
    towerMap,
    bearingSelect,
    bearingHelp,
    hikeArrow,
    zoomIn,
    zoomOut,
    centerPlayer,
    centerHome,
    homePin,
    homeGuide,
    markerForm,
    host,
}: {
    readonly viewport: HTMLElement;
    readonly coordinates: HTMLElement;
    readonly landmarks: HTMLElement;
    readonly towerMap: HTMLElement;
    readonly bearingSelect: HTMLSelectElement;
    readonly bearingHelp: HTMLElement;
    readonly hikeArrow: HTMLElement;
    readonly zoomIn: HTMLButtonElement;
    readonly zoomOut: HTMLButtonElement;
    readonly centerPlayer: HTMLButtonElement;
    readonly centerHome: HTMLButtonElement;
    readonly homePin: HTMLButtonElement;
    readonly homeGuide: HTMLElement;
    readonly markerForm: HTMLFormElement;
    readonly host: string;
}): {
    accept: (snapshot: MovementSnapshot, nearbyPointId: string | null) => void;
    readTowerMap: () => void;
    disconnect: () => void;
    setOpen: (isOpen: boolean) => void;
    dispose: () => void;
} => {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    const context = canvas.getContext('2d');
    let worldId: string | null = null;
    let visited = new Set<string>();
    let discovered = new Set<string>();
    let hasReadTowerMap = false;
    const isKnownLandmark = (site: (typeof mapLandmarks)[number]): boolean => {
        const isVisited = visited.has(chunkId(site.chunkX, site.chunkY));
        const requiresEntry = entrySites.some(entry => entry.id === site.id);

        return isVisited && (!requiresEntry || discovered.has(site.id));
    };
    let markers = new Map<string, MapMarker>();
    const storage = createMapStorage(host);
    let chunks = new Map<string, WorldChunk>();
    let position: WorldPosition | null = null;
    let center: WorldPosition | null = null;
    let home: BaseSite | undefined;
    let isHomeSelected = false;
    let pixelsPerMeter = 2;
    let frame = 0;
    let drag: { id: number; x: number; y: number } | null = null;

    const drawHome = (left: number, top: number): void => {
        const entrance = home?.position;
        centerHome.hidden = entrance === undefined;
        const selectedEntrance = isHomeSelected ? entrance : undefined;
        const guide =
            selectedEntrance !== undefined && position !== null
                ? describeHomeDirection({ player: position, entrance: selectedEntrance })
                : '';
        if (homeGuide.textContent !== guide) homeGuide.textContent = guide;
        homeGuide.hidden = guide === '';
        if (entrance === undefined) {
            homePin.hidden = true;

            return;
        }

        const x = (entrance.xMeters - left) * pixelsPerMeter;
        const y = (entrance.yMeters - top) * pixelsPerMeter;
        const isInsideX = x >= 0 && x < canvas.width;
        const isInsideY = y >= 0 && y < canvas.height;
        homePin.hidden = !isInsideX || !isInsideY;
        // Keep the 24 px icon and its 6 px gap clear of the entrance at the top edge.
        homePin.classList.toggle('below-entrance', y < 30);
        homePin.style.setProperty('--entrance-x', `${String(x)}px`);
        homePin.style.top = `${String(y)}px`;
    };
    const draw = (): void => {
        frame = 0;
        if (context === null || !canvas.isConnected) return;

        const { clientWidth: width, clientHeight: height } = viewport;
        if (width === 0 || height === 0) return;
        if (canvas.width !== width) canvas.width = width;
        if (canvas.height !== height) canvas.height = height;

        context.fillStyle = '#0b100e';
        context.fillRect(0, 0, width, height);
        if (center === null) return;

        const left = center.xMeters - width / (2 * pixelsPerMeter);
        const top = center.yMeters - height / (2 * pixelsPerMeter);
        drawHome(left, top);
        const nextChunks = new Map<string, WorldChunk>();
        for (
            let chunkY = chunkCoordinate(top);
            chunkY <= chunkCoordinate(top + height / pixelsPerMeter);
            chunkY++
        ) {
            for (
                let chunkX = chunkCoordinate(left);
                chunkX <= chunkCoordinate(left + width / pixelsPerMeter);
                chunkX++
            ) {
                const id = chunkId(chunkX, chunkY);
                if (!visited.has(id)) continue;

                const chunk =
                    chunks.get(id) ??
                    generateWorldChunk({ chunkX, chunkY, seed, generatorVersion });
                nextChunks.set(id, chunk);
                for (const tile of chunk.terrain) {
                    const x = (tile.xMeters - left) * pixelsPerMeter;
                    const y = (tile.yMeters - top) * pixelsPerMeter;
                    const size = chunk.tileSizeMeters * pixelsPerMeter;
                    context.fillStyle = terrainColors[tile.kind];
                    context.fillRect(
                        Math.floor(x),
                        Math.floor(y),
                        Math.ceil(x + size) - Math.floor(x),
                        Math.ceil(y + size) - Math.floor(y),
                    );
                }

                context.fillStyle = '#a6a593';
                for (const obstacle of chunk.obstacles) {
                    context.fillRect(
                        (obstacle.minXMeters - left) * pixelsPerMeter,
                        (obstacle.minYMeters - top) * pixelsPerMeter,
                        (obstacle.maxXMeters - obstacle.minXMeters) * pixelsPerMeter,
                        (obstacle.maxYMeters - obstacle.minYMeters) * pixelsPerMeter,
                    );
                }
                for (const landmark of mapLandmarks) {
                    if (
                        chunkId(landmark.chunkX, landmark.chunkY) !== id ||
                        !isKnownLandmark(landmark)
                    )
                        continue;
                    const { floor } = landmark;
                    const x = (floor.minXMeters - left) * pixelsPerMeter;
                    const y = (floor.minYMeters - top) * pixelsPerMeter;
                    context.strokeStyle =
                        landmark.id === 'military-warehouse' ? '#c9d99d' : '#efbd8b';
                    context.lineWidth = 2;
                    context.strokeRect(
                        x,
                        y,
                        floor.widthMeters * pixelsPerMeter,
                        floor.heightMeters * pixelsPerMeter,
                    );
                    context.font = '11px monospace';
                    context.strokeStyle = '#0b100e';
                    context.fillStyle = '#f5ecd8';
                    const isAboveWorkshop =
                        landmark.id === workshopHearth.id && pixelsPerMeter === 1;
                    const labelTop = isAboveWorkshop ? y - 11 : y - 4;
                    if (yards.some(site => site.id === landmark.id)) {
                        const isGutter = baseSites.some(site => site.roofRain.id === landmark.id);
                        if (isGutter) {
                            const top = y - 16 - 4 * pixelsPerMeter;
                            context.strokeText('Водосток', x, top);
                            context.fillText('Водосток', x, top);
                            continue;
                        }

                        const isBed = baseSites.some(site => site.potatoBed.id === landmark.id);
                        const isPile = baseSites.some(
                            site => site.stonePile.item.itemId === landmark.id,
                        );
                        const yardLabel = isPile ? 'Камни' : 'Очаг';
                        const text = isBed ? 'Грядка' : yardLabel;
                        const left = isPile ? x - context.measureText(text).width : x;
                        const below =
                            y +
                            floor.heightMeters * pixelsPerMeter +
                            (isBed ? 24 + pixelsPerMeter : 11);
                        context.strokeText(text, left, below);
                        context.fillText(text, left, below);
                        continue;
                    }

                    const right = x + floor.widthMeters * pixelsPerMeter + 4;
                    if (baseSites.some(site => site.id === landmark.id)) {
                        const centerY = y + (floor.heightMeters * pixelsPerMeter) / 2;
                        context.strokeText('Участок', right, centerY + 3);
                        context.fillText('Участок', right, centerY + 3);
                        continue;
                    }

                    const labelY =
                        landmark.id === 'east-home'
                            ? y + floor.heightMeters * pixelsPerMeter + 13
                            : labelTop;
                    // Keep the label clear of the next chunk painted to the east.
                    const isTowerSign = fireTower.destinations.some(
                        site => site.id === landmark.id,
                    );
                    const labelX =
                        landmark.id === fireTower.id || isTowerSign
                            ? right - context.measureText(landmark.name).width
                            : x;
                    context.strokeText(landmark.name, labelX, labelY);
                    context.fillText(landmark.name, labelX, labelY);
                }

                if (chunkX === medicalOutpost.chunkX && chunkY === medicalOutpost.chunkY) {
                    const { floor } = medicalOutpost;
                    const x = (floor.minXMeters + floor.widthMeters / 2 - left) * pixelsPerMeter;
                    const y = (floor.minYMeters + floor.heightMeters / 2 - top) * pixelsPerMeter;
                    context.fillStyle = '#f4c2ad';
                    context.fillRect(x - 4, y - 1, 8, 2);
                    context.fillRect(x - 1, y - 4, 2, 8);
                }
            }
        }

        chunks = nextChunks;
        canvas.dataset['visibleChunks'] = [...chunks.keys()].join(' ');
        canvas.dataset['pixelsPerMeter'] = String(pixelsPerMeter);
        context.strokeStyle = '#df9ced';
        context.lineWidth = 2;
        for (const marker of markers.values()) {
            const x = (marker.xMeters - left) * pixelsPerMeter;
            const y = (marker.yMeters - top) * pixelsPerMeter;
            context.strokeRect(x - 6, y - 6, 12, 12);
        }

        const centerX = width / 2;
        const centerY = height / 2;
        context.strokeStyle = '#ece7d9';
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(centerX - 7, centerY);
        context.lineTo(centerX + 7, centerY);
        context.moveTo(centerX, centerY - 7);
        context.lineTo(centerX, centerY + 7);
        context.stroke();

        if (position !== null) {
            context.beginPath();
            context.arc(
                (position.xMeters - left) * pixelsPerMeter,
                (position.yMeters - top) * pixelsPerMeter,
                4,
                0,
                2 * Math.PI,
            );
            context.fillStyle = '#ffda82';
            context.fill();
            context.strokeStyle = '#0b100e';
            context.stroke();
        }
    };
    const scheduleDraw = (): void => {
        if (canvas.isConnected && frame === 0) frame = requestAnimationFrame(draw);
    };
    const resize = new ResizeObserver(scheduleDraw);
    const listeners = new AbortController();
    const { signal } = listeners;
    const bearing = createHikeBearing({
        select: bearingSelect,
        help: bearingHelp,
        arrow: hikeArrow,
        getPlayer: () => position,
        isMapOpen: () => canvas.isConnected,
        signal,
    });
    let hints: readonly (typeof fireTower.destinations)[number][] = [];
    const updateChoices = (): void => {
        if (position === null) {
            bearing.setChoices([]);

            return;
        }

        const choices: HikeChoice[] = hints.map(site => ({
            kind: 'hint',
            id: site.id,
            label: `Схема · ${site.name}`,
            position: site.position,
        }));
        if (home !== undefined) {
            choices.push({
                kind: 'home',
                id: home.id,
                label: 'Дом · Вход',
                position: home.position,
            });
        }

        for (const marker of markers.values()) {
            choices.push({
                kind: 'marker',
                id: marker.id,
                label: `Метка · ${marker.label}`,
                position: marker,
            });
        }

        bearing.setChoices(choices);
    };
    const canMark = (): boolean => center !== null && visited.has(mapChunkId(center));
    const locate = (location: WorldPosition, selectHome = false): void => {
        center = location;
        isHomeSelected = selectHome;
        markerControls.updateTarget();
        scheduleDraw();
    };
    const markerControls = createMapMarkerControls({
        form: markerForm,
        canMark,
        locate,
        signal,
        save: (label, id) => {
            const previous = id === null ? undefined : markers.get(id);
            const isNewMarker = id === null && center !== null && canMark();
            if (previous === undefined && !isNewMarker) return null;

            const location = previous ?? center;
            if (location === null) return null;

            const marker = {
                xMeters: location.xMeters,
                yMeters: location.yMeters,
                id: id ?? crypto.getRandomValues(new Uint32Array(4)).join('-'),
                label,
            };
            markers.set(marker.id, marker);
            storage.save(marker);
            updateChoices();
            scheduleDraw();

            return marker;
        },
        remove: id => {
            markers.delete(id);
            storage.remove(id);
            updateChoices();
            scheduleDraw();
        },
    });
    const pan = (xPixels: number, yPixels: number): void => {
        if (center === null) return;

        locate({
            xMeters: center.xMeters + xPixels / pixelsPerMeter,
            yMeters: center.yMeters + yPixels / pixelsPerMeter,
        });
    };
    const zoom = (factor: number): void => {
        pixelsPerMeter = Math.max(1, Math.min(8, pixelsPerMeter * factor));
        scheduleDraw();
    };
    const onZoomIn = (): void => {
        zoom(2);
    };
    const onZoomOut = (): void => {
        zoom(0.5);
    };
    const onCenter = (): void => {
        if (position === null) return;

        locate(position);
    };
    const onHome = (): void => {
        if (home !== undefined) locate(home.position, true);
    };
    const onWheel = (event: WheelEvent): void => {
        event.preventDefault();
        if (event.deltaY !== 0) zoom(event.deltaY < 0 ? 2 : 0.5);
    };
    const onKey = (event: KeyboardEvent): void => {
        const direction = panDirections.get(event.key);
        if (direction === undefined) return;

        event.preventDefault();
        const [x, y] = direction;
        pan(x * 32, y * 32);
    };
    const onPointerDown = (event: PointerEvent): void => {
        if (event.target !== canvas) return;
        if (event.button !== 0 || drag !== null) return;

        viewport.focus({ preventScroll: true });
        viewport.setPointerCapture(event.pointerId);
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const onPointerMove = (event: PointerEvent): void => {
        if (drag?.id !== event.pointerId) return;

        pan(drag.x - event.clientX, drag.y - event.clientY);
        drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    };
    const onLostCapture = (): void => {
        drag = null;
    };
    zoomIn.addEventListener('click', onZoomIn, { signal });
    zoomOut.addEventListener('click', onZoomOut, { signal });
    centerPlayer.addEventListener('click', onCenter, { signal });
    centerHome.addEventListener('click', onHome, { signal });
    homePin.addEventListener('click', onHome, { signal });
    viewport.addEventListener('wheel', onWheel, { passive: false, signal });
    viewport.addEventListener('keydown', onKey, { signal });
    viewport.addEventListener('pointerdown', onPointerDown, { signal });
    viewport.addEventListener('pointermove', onPointerMove, { signal });
    viewport.addEventListener('lostpointercapture', onLostCapture, { signal });
    const updateLandmarks = (): void => {
        const known = mapLandmarks.filter(isKnownLandmark);
        const names = known.map(site => {
            const entry = document.createElement('li');
            entry.textContent = site.name;

            return entry;
        });
        landmarks.replaceChildren(...names);
        landmarks.hidden = names.length === 0;

        hints = hasReadTowerMap
            ? fireTower.destinations.filter(site => !known.some(entry => entry.id === site.id))
            : [];
        updateChoices();
        towerMap.hidden = !hasReadTowerMap;
        towerMap.replaceChildren();
        if (!hasReadTowerMap) return;

        if (hints.length === 0) {
            towerMap.textContent = 'Оба места со схемы разведаны.';

            return;
        }

        const heading = document.createElement('h3');
        heading.textContent = 'От вышки · не разведано';
        const list = document.createElement('ul');
        for (const site of hints) {
            const entry = document.createElement('li');
            const name = document.createElement('strong');
            name.textContent = site.name;
            entry.append(name, describeTowerDirection(site.position));
            list.append(entry);
        }

        towerMap.append(heading, list);
    };
    const updatePositionLabel = (): void => {
        const label =
            position === null
                ? 'Позиция игрока недоступна.'
                : `Игрок · ${position.xMeters.toFixed(1)}, ${position.yMeters.toFixed(1)} м`;
        if (coordinates.textContent !== label) coordinates.textContent = label;
    };
    const setOpen = (isOpen: boolean): void => {
        if (isOpen) {
            center = position ?? center;
            markerControls.updateTarget();
            updatePositionLabel();
            viewport.append(canvas);
            bearing.update();
            resize.observe(viewport);
            scheduleDraw();

            return;
        }

        resize.disconnect();
        cancelAnimationFrame(frame);
        frame = 0;
        if (drag !== null && viewport.hasPointerCapture(drag.id)) {
            viewport.releasePointerCapture(drag.id);
        }
        drag = null;
        isHomeSelected = false;
        homePin.hidden = true;
        homeGuide.hidden = true;
        canvas.remove();
        bearing.update();
        chunks.clear();
    };

    return {
        accept: ({ worldId: nextWorldId, player, baseWalls }, nearbyPointId) => {
            const nextPosition = player.position;
            const nextHome = baseSites.find(site => site.id === baseWalls?.siteId);
            const hasHomeChanged = home !== nextHome;
            const isNewWorld = nextWorldId !== worldId;
            if (isNewWorld || hasHomeChanged) {
                home = nextHome;
                isHomeSelected = false;
            }

            if (isNewWorld) {
                bearing.clear();
                worldId = nextWorldId;
                const records = storage.load(nextWorldId);
                visited = records.visited;
                discovered = records.landmarks;
                hasReadTowerMap = records.hasReadTowerMap;
                markers = new Map(
                    [...records.markers].filter(([, marker]) => visited.has(mapChunkId(marker))),
                );
                chunks.clear();
                center = null;
                markerControls.setMarkers(markers);
            }

            const chunkX = chunkCoordinate(nextPosition.xMeters);
            const chunkY = chunkCoordinate(nextPosition.yMeters);
            const isSupportedChunk = Math.abs(chunkX) <= 1_000_000 && Math.abs(chunkY) <= 1_000_000;
            const id = chunkId(chunkX, chunkY);
            const isNewVisit = isSupportedChunk && !visited.has(id);
            if (isNewVisit) {
                visited.add(id);
                storage.visit(id);
            }
            const entered = entrySites.find(site => {
                if (discovered.has(site.id)) return false;

                const isTowerDestination = fireTower.destinations.some(
                    place => place.id === site.id,
                );
                if (isTowerDestination && isInside(nextPosition, site)) return true;

                if (pointSites.some(point => point.id === site.id))
                    return site.id === nearbyPointId;

                return isInside(nextPosition, site);
            });
            const isFirstEntry = entered !== undefined;
            if (isFirstEntry) {
                discovered.add(entered.id);
                storage.discover(entered.id);
            }

            const isFirstPosition = position === null;
            const hasPositionChanged =
                nextPosition.xMeters !== position?.xMeters ||
                nextPosition.yMeters !== position.yMeters;
            position = nextPosition;
            center ??= position;
            centerPlayer.disabled = false;
            if (isNewWorld || isNewVisit || isFirstEntry) updateLandmarks();
            else if (isFirstPosition || hasHomeChanged) updateChoices();
            else if (hasPositionChanged) bearing.update();
            const shouldRedraw = isNewWorld || hasPositionChanged || isFirstEntry || hasHomeChanged;
            if (canvas.isConnected && shouldRedraw) {
                markerControls.updateTarget();
                updatePositionLabel();
                scheduleDraw();
            }
        },
        readTowerMap: () => {
            hasReadTowerMap = true;
            storage.markTowerMapRead();
            updateLandmarks();
        },
        disconnect: () => {
            position = null;
            home = undefined;
            updateChoices();
            isHomeSelected = false;
            centerPlayer.disabled = true;
            updatePositionLabel();
            scheduleDraw();
        },
        setOpen,
        dispose: () => {
            bearing.clear();
            setOpen(false);
            listeners.abort();
        },
    };
};
