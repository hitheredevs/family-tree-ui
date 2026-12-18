/**
 * Connector geometry for the tree canvas: spouse lines and parent → child
 * brackets, computed from node positions. Kept free of DOM/canvas code so
 * it can be checked offline (e.g. that no line crosses a node).
 */

export const NODE_W = 120;
/** Node metrics (close LOD) — floating avatar + labels, no card */
export const AVATAR_R = 34;
/** Avatar center sits slightly above node.y; labels hang below */
export const AVATAR_CY = -16;
/** Vertical extents used to attach connector lines */
export const NODE_TOP = 60;
export const NODE_BOTTOM = 52;
/** Lines keep at least this far (world units) from a node's centre: half
 *  the widest name label (NODE_W + 20) plus a margin. */
export const ROUTE_CLEAR = 85;
/** Narrowest gap between two nodes a vertical line may pass through;
 *  wider than a couple (200), so lines never squeeze between spouses. */
export const ROUTE_MIN_GAP = 2 * ROUTE_CLEAR + 60;

/* Softened bracket palette — one hue per family */
export const BRACKET_PALETTE = [
    '#818cf8', '#fbbf24', '#34d399', '#a78bfa', '#f472b6',
    '#22d3ee', '#fb923c', '#2dd4bf', '#c084fc', '#60a5fa',
    '#a3e635', '#fb7185',
];

export interface BBox {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

export interface SpouseLineGeom {
    points: Array<{ x: number; y: number }>;
    isEx: boolean;
    markX: number;
    markY: number;
    aId: string;
    bId: string;
    bbox: BBox;
}

export interface BracketGeom {
    color: string;
    /** sorted parent ids — one family can have brackets on several rows */
    familyKey: string;
    /** Parent junction → bar, routed through gaps between nodes */
    trunk: Array<{ x: number; y: number }>;
    barY: number;
    drops: Array<{ x: number; topY: number }>;
    /** parent + child ids — used to highlight the selected person's family */
    memberIds: Set<string>;
    bbox: BBox;
}

export interface GeometryEdge {
    sourceId: string;
    targetId: string;
    type: string;
    status: string;
}

/** Builds spouse lines and family brackets for the given nodes and edges. */
export function buildEdgeGeometry<N extends { id: string; x: number; y: number }>(
    nodes: N[],
    edges: GeometryEdge[],
): { spouseLines: SpouseLineGeom[]; brackets: BracketGeom[] } {
    const spouseLines: SpouseLineGeom[] = [];
    const brackets: BracketGeom[] = [];
    const nodeMap = new Map<string, N>();
    for (const n of nodes) nodeMap.set(n.id, n);

    /* ---- Node x positions per row (sorted), for routing ---- */
    const rowXs = new Map<number, number[]>();
    for (const n of nodeMap.values()) {
        const xs = rowXs.get(n.y);
        if (xs) xs.push(n.x);
        else rowXs.set(n.y, [n.x]);
    }
    for (const xs of rowXs.values()) xs.sort((a, b) => a - b);
    const rowYs = [...rowXs.keys()].sort((a, b) => a - b);
    const rowXsForSpouses = rowXs;

    /* ---- Spouse lines (deduped pairs) ---- */
    const drawnSpouses = new Set<string>();
    /* ---- Child → parents in a single pass ---- */
    const childParents = new Map<string, string[]>();

    for (const edge of edges) {
        if (edge.type === 'SPOUSE') {
            const a = nodeMap.get(edge.sourceId);
            const b = nodeMap.get(edge.targetId);
            if (!a || !b) continue;
            const key = edge.sourceId < edge.targetId
                ? `${edge.sourceId}-${edge.targetId}`
                : `${edge.targetId}-${edge.sourceId}`;
            if (drawnSpouses.has(key)) continue;
            drawnSpouses.add(key);

            const isEx = edge.status === 'divorced' || edge.status === 'EX';
            const left = a.x < b.x ? a : b;
            const right = a.x < b.x ? b : a;
            const attach = AVATAR_R + 8;
            const leftEdge = left.x + attach;
            const rightEdge = right.x - attach;
            const lineY = (a.y + b.y) / 2 + AVATAR_CY; // avatar level
            const gap = right.x - left.x;

            let points: Array<{ x: number; y: number }>;
            let markX: number;
            let markY: number;

            // Straight only for neighbours; if anyone stands between
            // the two spouses, go over the row instead of through them.
            const between = (rowXsForSpouses.get(left.y) ?? []).some(
                (x) => x > left.x + 1 && x < right.x - 1,
            );
            if (gap <= 420 && !between && left.y === right.y) {
                points = [
                    { x: leftEdge, y: lineY },
                    { x: rightEdge, y: lineY },
                ];
                markX = (leftEdge + rightEdge) / 2;
                markY = lineY;
            } else {
                /* Far apart — route above both nodes */
                const routeY = Math.min(a.y, b.y) - NODE_TOP - 22;
                points = [
                    { x: leftEdge, y: lineY },
                    { x: leftEdge + 18, y: lineY },
                    { x: leftEdge + 18, y: routeY },
                    { x: rightEdge - 18, y: routeY },
                    { x: rightEdge - 18, y: lineY },
                    { x: rightEdge, y: lineY },
                ];
                markX = (left.x + right.x) / 2;
                markY = routeY;
            }

            let minX = Infinity, minY2 = Infinity, maxX = -Infinity, maxY2 = -Infinity;
            for (const p of points) {
                if (p.x < minX) minX = p.x;
                if (p.x > maxX) maxX = p.x;
                if (p.y < minY2) minY2 = p.y;
                if (p.y > maxY2) maxY2 = p.y;
            }

            spouseLines.push({
                points,
                isEx,
                markX,
                markY,
                aId: edge.sourceId,
                bId: edge.targetId,
                bbox: { minX, minY: minY2, maxX, maxY: maxY2 },
            });
        } else if (edge.type === 'PARENT') {
            /* edge: sourceId=parent, targetId=child */
            if (!nodeMap.has(edge.sourceId) || !nodeMap.has(edge.targetId)) continue;
            const bucket = childParents.get(edge.targetId);
            if (bucket) {
                if (!bucket.includes(edge.sourceId)) bucket.push(edge.sourceId);
            } else {
                childParents.set(edge.targetId, [edge.sourceId]);
            }
        }
    }

    /* ---- Group children by parent-set → families ---- */
    const familyMap = new Map<string, { parentIds: string[]; childIds: string[] }>();
    for (const [childId, parentIds] of childParents) {
        const sorted = [...parentIds].sort();
        const key = sorted.join(',');
        let fam = familyMap.get(key);
        if (!fam) {
            fam = { parentIds: sorted, childIds: [] };
            familyMap.set(key, fam);
        }
        fam.childIds.push(childId);
    }

    /* ---- Routing helpers: lines never cross a node ---- */

    /** A node (or its label) occupies x in row y */
    const blocked = (y: number, x: number) => {
        const xs = rowXs.get(y);
        if (!xs) return false;
        let lo = 0;
        let hi = xs.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (xs[mid] < x - ROUTE_CLEAR) lo = mid + 1;
            else hi = mid;
        }
        return lo < xs.length && xs[lo] <= x + ROUTE_CLEAR;
    };
    /** Nearest x to `x` where a vertical line passes row y clear of nodes */
    const channelX = (y: number, x: number) => {
        if (!blocked(y, x)) return x;
        const xs = rowXs.get(y)!;
        let best = xs[0] - 2 * ROUTE_CLEAR;
        const right = xs[xs.length - 1] + 2 * ROUTE_CLEAR;
        if (Math.abs(right - x) < Math.abs(best - x)) best = right;
        for (let i = 1; i < xs.length; i++) {
            if (xs[i] - xs[i - 1] < ROUTE_MIN_GAP) continue;
            const mid = (xs[i] + xs[i - 1]) / 2;
            if (Math.abs(mid - x) < Math.abs(best - x)) best = mid;
        }
        return best;
    };
    const rowAbove = (y: number) => {
        const i = rowYs.indexOf(y);
        return i > 0 ? rowYs[i - 1] : y - 600;
    };

    /** The clear stretch of row y around x, between its two neighbours */
    const channelSpan = (y: number, x: number) => {
        const xs = rowXs.get(y) ?? [];
        let lo = 0;
        let hi = xs.length;
        while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (xs[mid] < x) lo = mid + 1;
            else hi = mid;
        }
        const left = lo > 0 ? xs[lo - 1] : -Infinity;
        const right = lo < xs.length ? xs[lo] : Infinity;
        return {
            key: `${left}|${right}`,
            lo: left === -Infinity ? x - 4 * ROUTE_CLEAR : left + ROUTE_CLEAR,
            hi: right === Infinity ? x + 4 * ROUTE_CLEAR : right - ROUTE_CLEAR,
        };
    };

    /* ---- One bracket per (family, children's row) ---- */
    interface RawBracket {
        familyKey: string;
        color: string;
        parentRowY: number;
        childRowY: number;
        /** trunk up to (but not including) the bar */
        trunk: Array<{ x: number; y: number }>;
        /** where the trunk currently is while it is being routed */
        x: number;
        /** the gap the bar sits in: just above the children's row */
        gapTop: number;
        gapBot: number;
        children: N[];
        minX: number;
        maxX: number;
        track: number;
    }
    const rawBrackets: RawBracket[] = [];

    for (const [familyKey, family] of familyMap) {
        const parentPositions = family.parentIds
            .map((id) => nodeMap.get(id))
            .filter((n): n is N => !!n);
        if (parentPositions.length === 0) continue;

        const allChildren = family.childIds
            .map((id) => nodeMap.get(id))
            .filter((n): n is N => !!n);
        if (allChildren.length === 0) continue;

        const junctionX =
            parentPositions.reduce((s, p) => s + p.x, 0) / parentPositions.length;
        const parentRowY = Math.max(...parentPositions.map((p) => p.y));

        /* Stable color: hash the family key */
        let h = 0;
        for (let i = 0; i < familyKey.length; i++) h = ((h << 5) - h + familyKey.charCodeAt(i)) | 0;
        const color = BRACKET_PALETTE[((h % BRACKET_PALETTE.length) + BRACKET_PALETTE.length) % BRACKET_PALETTE.length];

        const byRow = new Map<number, N[]>();
        for (const c of allChildren) {
            const list = byRow.get(c.y);
            if (list) list.push(c);
            else byRow.set(c.y, [c]);
        }

        for (const [childRowY, rowChildren] of byRow) {
            rawBrackets.push({
                familyKey,
                color,
                parentRowY,
                childRowY,
                trunk: [{ x: junctionX, y: parentRowY + NODE_BOTTOM }],
                x: junctionX,
                gapTop: rowAbove(childRowY) + NODE_BOTTOM,
                gapBot: childRowY - NODE_TOP,
                children: rowChildren.sort((a, b) => a.x - b.x),
                minX: 0,
                maxX: 0,
                track: 0,
            });
        }
    }

    /* ---- Trunks: walk down from the parents, row by row. In every row
     * between parents and children a trunk steps sideways (in the gap
     * above that row) into a clear channel, so it never runs through
     * someone. All trunks crossing a row are routed together: families
     * sharing a channel get their own line in it, and their sideways
     * steps get their own heights, so two families are never drawn on
     * top of each other (which reads as a relation that isn't there). */
    const SPREAD_STEP = 22;
    const JOG_STEP = 10;
    for (const ry of rowYs) {
        const active = rawBrackets.filter((b) => b.parentRowY < ry && ry < b.childRowY);
        if (active.length === 0) continue;

        const channels = new Map<
            string,
            { lo: number; hi: number; items: Array<{ b: RawBracket; want: number }> }
        >();
        for (const b of active) {
            const want = channelX(ry, b.x);
            const span = channelSpan(ry, want);
            const channel = channels.get(span.key);
            if (channel) channel.items.push({ b, want });
            else channels.set(span.key, { lo: span.lo, hi: span.hi, items: [{ b, want }] });
        }

        const moves: Array<{ b: RawBracket; nx: number }> = [];
        for (const channel of channels.values()) {
            const { items } = channel;
            if (items.length === 1) {
                if (items[0].want !== items[0].b.x) moves.push({ b: items[0].b, nx: items[0].want });
                continue;
            }
            // One line per family (a family with children on several rows
            // keeps a single line), in the order they arrive so the
            // parallel lines don't cross
            const families = [...new Set(items.map((it) => it.b.familyKey))];
            const firstX = new Map<string, number>();
            for (const it of items) {
                const seen = firstX.get(it.b.familyKey);
                if (seen === undefined || it.b.x < seen) firstX.set(it.b.familyKey, it.b.x);
            }
            families.sort((p, q) => firstX.get(p)! - firstX.get(q)! || p.localeCompare(q));
            const n = families.length;
            const step = Math.max(0, Math.min(SPREAD_STEP, (channel.hi - channel.lo) / (n + 1)));
            const half = (step * (n - 1)) / 2;
            const wanted = items.reduce((s, it) => s + it.want, 0) / items.length;
            const centre = n === 1 ? items[0].want : Math.min(Math.max(wanted, channel.lo + half), channel.hi - half);
            const slot = new Map(families.map((f, i) => [f, centre - half + i * step]));
            for (const it of items) {
                const nx = slot.get(it.b.familyKey)!;
                if (Math.abs(nx - it.b.x) > 0.01) moves.push({ b: it.b, nx });
            }
        }
        if (moves.length === 0) continue;

        const top = rowAbove(ry) + NODE_BOTTOM;
        const gapH = ry - NODE_TOP - top;
        moves.sort((p, q) => p.b.x - q.b.x || p.nx - q.nx);
        const jogFamilies = [...new Set(moves.map((m) => m.b.familyKey))];
        const jogStep =
            jogFamilies.length > 1 ? Math.min(JOG_STEP, (gapH * 0.14) / (jogFamilies.length - 1)) : 0;
        for (const { b, nx } of moves) {
            const jogY = top + gapH * 0.06 + jogFamilies.indexOf(b.familyKey) * jogStep;
            b.trunk.push({ x: b.x, y: jogY }, { x: nx, y: jogY });
            b.x = nx;
        }
    }

    for (const b of rawBrackets) {
        const xs = [b.x, ...b.children.map((c) => c.x)];
        b.minX = Math.min(...xs);
        b.maxX = Math.max(...xs);
    }

    /* ---- Lanes: bars sharing a gap get their own height when they
     * overlap sideways; bars that don't overlap reuse a lane ---- */
    const LANE_PAD = 40;
    const MAX_LANE_STEP = 24;
    const gapGroups = new Map<number, RawBracket[]>();
    for (const b of rawBrackets) {
        const k = Math.round(b.gapBot);
        const group = gapGroups.get(k);
        if (group) group.push(b);
        else gapGroups.set(k, [b]);
    }

    const barYOf = new Map<RawBracket, number>();
    for (const group of gapGroups.values()) {
        group.sort((a, b) => a.minX - b.minX || a.maxX - b.maxX);
        const laneEnds: number[] = [];
        for (const b of group) {
            let lane = laneEnds.findIndex((end) => end + LANE_PAD < b.minX);
            if (lane === -1) {
                lane = laneEnds.length;
                laneEnds.push(b.maxX);
            } else {
                laneEnds[lane] = b.maxX;
            }
            b.track = lane;
        }
        const gapTop = Math.max(...group.map((b) => b.gapTop));
        const gapBot = Math.min(...group.map((b) => b.gapBot));
        const gapH = gapBot - gapTop;
        const margin = gapH * 0.22;
        const usable = gapH - 2 * margin;
        const lanes = laneEnds.length;
        const step = lanes > 1 ? Math.min(MAX_LANE_STEP, usable / (lanes - 1)) : 0;
        const startY = gapTop + margin + (usable - step * (lanes - 1)) / 2;
        for (const b of group) barYOf.set(b, startY + b.track * step);
    }

    for (const b of rawBrackets) {
        const barY = barYOf.get(b) ?? (b.gapTop + b.gapBot) / 2;
        const trunk = [...b.trunk, { x: b.x, y: barY }];
        const drops = b.children.map((c) => ({ x: c.x, topY: c.y - NODE_TOP }));

        const memberIds = new Set<string>(b.familyKey.split(','));
        for (const c of b.children) memberIds.add(c.id);

        const allX = [...trunk.map((p) => p.x), ...drops.map((d) => d.x)];
        const allY = [...trunk.map((p) => p.y), ...drops.map((d) => d.topY), barY];
        brackets.push({
            color: b.color,
            familyKey: b.familyKey,
            trunk,
            barY,
            drops,
            memberIds,
            bbox: {
                minX: Math.min(...allX),
                maxX: Math.max(...allX),
                minY: Math.min(...allY),
                maxY: Math.max(...allY),
            },
        });
    }

    return { spouseLines, brackets };
}
