/** DOTween.Shake scalar overload, CN 1.7 native RVA 0x87387cc.
 * Unity's global RNG state is not available in a web replay; inject random to replay it.
 * The native count, alternating angles, spherical orientation and final zero are retained.
 */
export function scalarShake(duration: number, strength: number, planar: boolean, random: () => number, vibrato = 15) {
    const count = Math.max(2, Math.floor(duration * vibrato));
    const points: {
        x: number;
        y: number;
        z: number;
    }[] = [];
    let angle = random() * 360;
    for (let i = 0; i < count - 1; i++) {
        if (i)
            angle += -180 + (random() * 2 - 1) * 90;
        const theta = angle * Math.PI / 180;
        const phi = planar ? 0 : (random() * 2 - 1) * Math.PI / 2;
        const x = Math.cos(theta) * strength;
        points.push({ x: x * Math.cos(phi), y: Math.sin(theta) * strength, z: -x * Math.sin(phi) });
    }
    points.push({ x: 0, y: 0, z: 0 });
    return points;
}
/** Vector3ArrayPlugin.EvaluateAndApply RVA 0x876988c uses midpoint-to-even snapping. */
export function unityRound(value: number): number {
    const floor = Math.floor(value), fraction = value - floor;
    return fraction === 0.5 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(value);
}
/** Vector overload of the same native Shake core. Native clips each component
 * against the current vector length, then normalizes to the original magnitude.
 * This intentionally retains its sequential X/Y/Z operation order. */
export function vectorShake(duration: number, strength: {
    x: number;
    y: number;
    z: number;
}, random: () => number, vibrato = 8) {
    const count = Math.max(2, Math.floor(duration * vibrato));
    const points: {
        x: number;
        y: number;
        z: number;
    }[] = [];
    const amplitude = Math.hypot(strength.x, strength.y, strength.z);
    let angle = random() * 360;
    for (let i = 0; i < count - 1; i++) {
        if (i)
            angle += -180 + (random() * 2 - 1) * 90;
        const theta = angle * Math.PI / 180, phi = (random() * 2 - 1) * Math.PI / 2;
        let x = Math.cos(theta) * amplitude * Math.cos(phi), y = Math.sin(theta) * amplitude, z = -Math.cos(theta) * amplitude * Math.sin(phi);
        let length = Math.hypot(x, y, z);
        if (strength.x * strength.x < length * length)
            x = strength.x * x / length;
        length = Math.hypot(x, y, z);
        if (strength.y * strength.y < length * length)
            y = strength.y * y / length;
        length = Math.hypot(x, y, z);
        if (strength.z * strength.z < length * length)
            z = strength.z * z / length;
        length = Math.hypot(x, y, z);
        points.push(length > 0.00001 ? { x: x * amplitude / length, y: y * amplitude / length, z: z * amplitude / length } : { x: 0, y: 0, z: 0 });
    }
    points.push({ x: 0, y: 0, z: 0 });
    return points;
}
