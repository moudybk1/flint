"use client";
// The landing page's one object: the Flint emblem as a machined instrument. Two orbit rings
// about a spark. The coral enamel in the outer ring runs along the share of an option that is
// still a live claim; the periwinkle enamel in the inner ring runs along the share that has
// unlocked to its writer. three.js is loaded after first paint and only by this file.
import { useEffect, useRef } from "react";
import type { BufferGeometry, Material, WebGLRenderer } from "three";

import { onFrame } from "@/lib/live";

const TAU = Math.PI * 2;
type Profile = [radius: number, height: number][];

// Cross-sections, counter-clockwise in (radius, height). A band with chamfered edges and a
// channel cut into its outer and inner walls; the enamel is a strip lying in each channel.
const CHAMFER = 0.02;
const CHANNEL = 0.016;
function profiles(R: number, w: number, t: number): { metal: Profile; outer: Profile; inner: Profile } {
  const o = R + t / 2, n = R - t / 2, h = w / 2, g = w * 0.21, e = g - 0.004, lip = CHANNEL * 0.45;
  return {
    metal: [
      [n + CHAMFER, -h], [o - CHAMFER, -h], [o, -h + CHAMFER],
      [o, -g], [o - CHANNEL, -g], [o - CHANNEL, g], [o, g],
      [o, h - CHAMFER], [o - CHAMFER, h], [n + CHAMFER, h], [n, h - CHAMFER],
      [n, g], [n + CHANNEL, g], [n + CHANNEL, -g], [n, -g],
      [n, -h + CHAMFER],
    ],
    outer: [[o - CHANNEL, -e], [o - lip, -e], [o - lip, e], [o - CHANNEL, e]],
    inner: [[n + lip, -e], [n + CHANNEL, -e], [n + CHANNEL, e], [n + lip, e]],
  };
}

export function Sculpture({ share, turn, wire = false, label, className }: {
  /** Live share of the claim, 0..1. Read every frame. */
  share: () => number;
  /** Rotation about the vertical axis, in turns. Read every frame and eased towards. */
  turn?: () => number;
  /** Drawn as dashed edges instead of metal. */
  wire?: boolean;
  label: string;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fns = useRef({ share, turn });
  fns.current = { share, turn };

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let dispose: (() => void) | undefined;
    let gone = false;

    void import("three").then((T) => {
      if (gone) return;
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      let renderer: WebGLRenderer;
      try {
        renderer = new T.WebGLRenderer({ canvas: el, antialias: true, alpha: true, powerPreference: "high-performance" });
      } catch {
        return; // No WebGL: the page reads the same without the object.
      }
      renderer.toneMapping = T.NeutralToneMapping;
      renderer.toneMappingExposure = 1.1;
      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera(24, 1, 0.1, 60);
      const trash: { dispose(): void }[] = [renderer];
      const keep = <X extends { dispose(): void }>(x: X) => (trash.push(x), x);

      if (!wire) {
        // What the metal reflects: a pale sky over dark ground, split by a bright horizon, the way
        // chrome is lit for a photograph, plus soft boxes for the highlights. It is kept neutral so
        // the metal reads as silver; two small panels add a trace of the brand's colours.
        const studio = new T.Scene();
        const dome = keep(new T.SphereGeometry(30, 48, 128));
        const sky: [at: number, hex: number][] = [[-1, 0x0e0d1c], [-0.4, 0x25243a], [-0.02, 0x4c4d68], [0, 0xffffff], [0.05, 0xd5d9ea], [0.5, 0x8689a8], [1, 0x3b3c56]];
        const tint: number[] = [];
        const from = new T.Color(), to = new T.Color();
        for (let k = 0; k < dome.attributes.position.count; k++) {
          const y = Math.min(1, Math.max(-1, dome.attributes.position.getY(k) / 30));
          const j = Math.max(1, sky.findIndex(([at]) => at >= y));
          from.setHex(sky[j - 1][1]).lerp(to.setHex(sky[j][1]), (y - sky[j - 1][0]) / (sky[j][0] - sky[j - 1][0]));
          tint.push(from.r, from.g, from.b);
        }
        dome.setAttribute("color", new T.Float32BufferAttribute(tint, 3));
        studio.add(new T.Mesh(dome, keep(new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide }))));
        const box = (hex: number, power: number, x: number, y: number, z: number, w: number, h: number) => {
          const m = new T.Mesh(keep(new T.PlaneGeometry(w, h)), keep(new T.MeshBasicMaterial({ color: new T.Color(hex).multiplyScalar(power), side: T.DoubleSide })));
          m.position.set(x, y, z);
          m.lookAt(0, 0, 0);
          studio.add(m);
        };
        box(0xffffff, 16, 2, 16, 6, 18, 9);
        box(0xffffff, 10, -15, 4, 7, 4, 18);
        box(0xe4e9ff, 7, 14, 2, -6, 3, 16);
        box(0xffffff, 3.4, 0, 3, 18, 26, 12);
        box(0x6366f1, 5, -8, -9, -10, 9, 4);
        box(0xfb7185, 5, 9, -9, 8, 4, 3);
        const pmrem = keep(new T.PMREMGenerator(renderer));
        scene.environment = keep(pmrem.fromScene(studio, 0)).texture;
      }

      /** A ring swept from a profile. Each edge keeps its own normal, so a chamfer catches the light as a line, the way machined metal does. */
      const band = (profile: Profile, length: number): BufferGeometry => {
        const segs = Math.max(2, Math.ceil((length / TAU) * 240));
        const pos: number[] = [], nor: number[] = [], idx: number[] = [];
        profile.forEach(([r0, y0], k) => {
          const [r1, y1] = profile[(k + 1) % profile.length];
          const len = Math.hypot(r1 - r0, y1 - y0), nr = (y1 - y0) / len, ny = (r0 - r1) / len, base = pos.length / 3;
          for (let s = 0; s <= segs; s++) {
            const a = (length * s) / segs, c = Math.cos(a), sn = Math.sin(a);
            pos.push(r0 * c, y0, r0 * sn, r1 * c, y1, r1 * sn);
            nor.push(nr * c, ny, nr * sn, nr * c, ny, nr * sn);
            if (s < segs) idx.push(base + s * 2, base + s * 2 + 1, base + s * 2 + 2, base + s * 2 + 1, base + s * 2 + 3, base + s * 2 + 2);
          }
        });
        const geo = new T.BufferGeometry();
        geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
        geo.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
        geo.setIndex(idx);
        return geo;
      };

      const chrome = keep(new T.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.09 }));
      const dashes = keep(new T.LineDashedMaterial({ color: 0xffffff, transparent: true, opacity: 0.62, dashSize: 0.028, gapSize: 0.034 }));
      // Lacquer set into the channels: lit from within just enough to stay its own colour in shadow.
      const enamel = (hex: number) => keep(new T.MeshStandardMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.55, metalness: 0, roughness: 0.32, side: T.DoubleSide }));
      /** The part in metal, or in wire mode its hard edges as a dashed drawing. */
      const part = (geo: BufferGeometry, material: Material) => {
        keep(geo);
        if (!wire) return new T.Mesh(geo, material);
        const lines = new T.LineSegments(keep(new T.EdgesGeometry(geo, 24)), dashes);
        lines.computeLineDistances();
        return lines;
      };

      const rig = new T.Group();
      scene.add(rig);
      const UP = new T.Vector3(0, 1, 0);
      const ring = (R: number, w: number, t: number, lean: number, hex: number) => {
        const p = profiles(R, w, t);
        // The ring's axis leans out of the screen, so it is seen as an ellipse whose long axis is a diagonal.
        const tilt = new T.Group();
        const face = 0.4, flat = Math.sqrt(1 - face * face), a = (lean * Math.PI) / 180;
        tilt.quaternion.setFromUnitVectors(UP, new T.Vector3(Math.cos(a) * flat, Math.sin(a) * flat, face));
        const spin = new T.Group();
        spin.add(part(band(p.metal, TAU), chrome));
        const strips = wire ? [] : [p.outer, p.inner].map((profile) => {
          const m = new T.Mesh(new T.BufferGeometry(), enamel(hex));
          spin.add(m);
          return { m, profile };
        });
        tilt.add(spin);
        rig.add(tilt);
        let shown = -1;
        return {
          spin,
          /** Lay the enamel along `f` of the circumference. Rebuilt only when it has moved by a visible amount. */
          set(f: number) {
            if (Math.abs(f - shown) < 0.002) return;
            shown = f;
            for (const { m, profile } of strips) {
              m.geometry.dispose();
              m.geometry = band(profile, TAU * f);
              m.visible = f > 0.002;
            }
          },
          dispose: () => strips.forEach(({ m }) => m.geometry.dispose()),
        };
      };
      const live = ring(1.6, 0.38, 0.11, 145, 0xff5876);
      const unlocked = ring(1.2, 0.34, 0.1, 35, 0x6d76ff);
      trash.push(live, unlocked);

      // The spark at the centre: the emblem's four-point star, cut as a jewel from two crossed spindles.
      const core = new T.Group();
      const jewel = keep(new T.MeshStandardMaterial({ color: 0xffb09c, emissive: 0xfb7185, emissiveIntensity: 0.42, metalness: 1, roughness: 0.16, flatShading: true }));
      for (const [x, y] of [[0.56, 0.14], [0.14, 0.56]]) {
        const spindle = part(new T.OctahedronGeometry(1), jewel);
        spindle.scale.set(x, y, 0.15);
        core.add(spindle);
      }
      rig.add(core);

      const size = new ResizeObserver(() => {
        const w = el.clientWidth, h = el.clientHeight;
        if (!w || !h) return;
        renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        // Framed on the shorter side, so the object is whole in a tall canvas and in a wide one.
        camera.position.z = 9.6 / Math.min(1, camera.aspect);
        camera.updateProjectionMatrix();
        draw();
      });

      // Pointer parallax, for pointers that hover.
      let px = 0, py = 0;
      const move = (ev: PointerEvent) => {
        px = ev.clientX / innerWidth - 0.5;
        py = ev.clientY / innerHeight - 0.5;
      };
      if (!calm && matchMedia("(hover: hover)").matches) addEventListener("pointermove", move, { passive: true });

      const shownCanvas: HTMLCanvasElement = el;
      const born = performance.now();
      let yaw = -1.1, pitch = 0.25;
      function draw() {
        const now = performance.now() / 1000, age = (performance.now() - born) / 1000;
        const f = Math.min(1, Math.max(0, fns.current.share()));
        live.set(f);
        unlocked.set(1 - f);
        const turned = (fns.current.turn?.() ?? 0) * TAU;
        if (calm) {
          yaw = turned;
          pitch = 0;
        } else {
          live.spin.rotation.y = now * 0.1;
          unlocked.spin.rotation.y = 2 - now * 0.075;
          core.rotation.set(0, Math.sin(now * 0.4) * 0.55, Math.sin(now * 0.27) * 0.1);
          yaw += (turned + px * 0.3 + Math.sin(now * 0.21) * 0.14 - yaw) * 0.05;
          pitch += (py * 0.16 + Math.sin(now * 0.29) * 0.04 - pitch) * 0.05;
        }
        rig.rotation.set(pitch, yaw, 0);
        // Arrives by growing the last few percent, so it is never seen popping in.
        rig.scale.setScalar(calm ? 1 : 1 - 0.08 * Math.exp(-age * 2.4));
        renderer.render(scene, camera);
        shownCanvas.style.opacity = "1";
      }

      size.observe(el);
      let stop: (() => void) | undefined;
      const seen = new IntersectionObserver(([entry]) => {
        stop?.();
        stop = entry.isIntersecting ? onFrame(draw) : undefined;
      }, { rootMargin: "120px" });
      seen.observe(el);

      dispose = () => {
        stop?.();
        seen.disconnect();
        size.disconnect();
        removeEventListener("pointermove", move);
        trash.forEach((x) => x.dispose());
      };
    });

    return () => {
      gone = true;
      dispose?.();
    };
  }, [wire]);

  return <canvas ref={canvas} role="img" aria-label={label} className={className} style={{ opacity: 0, transition: "opacity 1.2s ease" }} />;
}
