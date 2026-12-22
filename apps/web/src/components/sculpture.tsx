"use client";
// The landing page's one object: the Flint emblem as a machined instrument. Two orbit rings
// about a spark. The coral enamel in the outer ring runs along the share of an option that is
// still a live claim; the periwinkle enamel in the inner ring runs along the share that has
// unlocked to its writer. three.js is loaded after first paint and only by this file.
import { useEffect, useRef } from "react";
import type { BufferGeometry, WebGLRenderer } from "three";

import { onFrame } from "@/lib/live";

const TAU = Math.PI * 2;
type Profile = [radius: number, height: number][];

// Cross-sections, counter-clockwise in (radius, height). A band with chamfered edges and a
// channel cut into its outer and inner walls; the enamel is a strip lying in each channel.
const CHAMFER = 0.02;
const CHANNEL = 0.016;
const MARKS = 180;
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

export function Sculpture({ share, turn, label, className }: {
  /** Live share of the claim, 0..1. Read every frame. */
  share: () => number;
  /** Rotation about the vertical axis, in turns. Read every frame and eased towards. */
  turn?: () => number;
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

      // What the metal reflects: a pale sky over dark ground, split by a bright horizon, the way
      // chrome is lit for a photograph, plus soft boxes for the highlights. It is kept neutral so
      // the metal reads as silver; two wide, faint panels add a trace of the brand's colours.
      const studio = new T.Scene();
      const dome = keep(new T.SphereGeometry(30, 64, 192));
      const sky: [at: number, hex: number][] = [[-1, 0x0b0a18], [-0.45, 0x1f1e33], [-0.05, 0x55577a], [0.015, 0xf4f6ff], [0.09, 0xc9cee4], [0.5, 0x7c80a3], [1, 0x33344f]];
      const tint: number[] = [];
      const from = new T.Color(), to = new T.Color();
      for (let k = 0; k < dome.attributes.position.count; k++) {
        const y = Math.min(1, Math.max(-1, dome.attributes.position.getY(k) / 30));
        const j = Math.max(1, sky.findIndex(([at]) => at >= y));
        const f = (y - sky[j - 1][0]) / (sky[j][0] - sky[j - 1][0]);
        from.setHex(sky[j - 1][1]).lerp(to.setHex(sky[j][1]), f * f * (3 - 2 * f));
        tint.push(from.r, from.g, from.b);
      }
      dome.setAttribute("color", new T.Float32BufferAttribute(tint, 3));
      studio.add(new T.Mesh(dome, keep(new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide }))));
      /** A soft box: its light falls off towards the edges over `soft` of its width, so a reflection never ends in a hard corner. */
      const N = 64;
      const box = (hex: number, power: number, x: number, y: number, z: number, w: number, h: number, soft: number) => {
        const edge = (n: number) => { const f = Math.min(1, Math.min(n + 0.5, N - n - 0.5) / N / soft); return f * f * (3 - 2 * f); };
        const px = new Uint8Array(N * N * 4);
        for (let k = 0; k < N * N; k++) px.fill(255 * edge(k % N) * edge(Math.floor(k / N)), k * 4, k * 4 + 4);
        const map = keep(new T.DataTexture(px, N, N));
        map.magFilter = map.minFilter = T.LinearFilter;
        map.needsUpdate = true;
        const m = new T.Mesh(keep(new T.PlaneGeometry(w, h)), keep(new T.MeshBasicMaterial({ color: new T.Color(hex).multiplyScalar(power), map, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide })));
        m.position.set(x, y, z);
        m.lookAt(0, 0, 0);
        studio.add(m);
      };
      box(0xffffff, 15, 2, 16, 6, 20, 9, 0.16);
      box(0xffffff, 10, -15, 4, 7, 4.5, 20, 0.3);
      box(0xe4e9ff, 7, 14, 2, -6, 3.5, 18, 0.3);
      box(0xffffff, 3, 0, 3, 18, 28, 13, 0.3);
      box(0x6366f1, 2.6, -9, -9, -10, 22, 12, 0.5);
      box(0xfb7185, 1.8, 10, -9, 9, 14, 10, 0.5);
      // Rendered at twice PMREM's own size: at the scale of the hero the default shows its pixels in the metal.
      const cube = keep(new T.WebGLCubeRenderTarget(512, { type: T.HalfFloatType }));
      new T.CubeCamera(0.1, 100, cube).update(renderer, studio);
      const pmrem = keep(new T.PMREMGenerator(renderer));
      scene.environment = keep(pmrem.fromCubemap(cube.texture)).texture;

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

      const chrome = keep(new T.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.07 }));
      const engraved = keep(new T.MeshStandardMaterial({ color: 0x23213f, metalness: 1, roughness: 0.5 }));
      // Lacquer set into the channels, under a clear coat: lit from within just enough to stay its own colour in shadow.
      const enamel = (hex: number) => keep(new T.MeshPhysicalMaterial({ color: hex, emissive: hex, emissiveIntensity: 0.42, metalness: 0, roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05, side: T.DoubleSide }));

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
        spin.add(new T.Mesh(keep(band(p.metal, TAU)), chrome));
        // Graduations beside the channel, as on a bezel: every fifth one is longer. They give the metal its scale.
        const marks = new T.InstancedMesh(keep(new T.BoxGeometry(0.003, 1, 0.0055)), engraved, MARKS);
        const at = new T.Object3D();
        for (let k = 0; k < MARKS; k++) {
          const angle = (k / MARKS) * TAU, long = k % 5 === 0 ? 0.052 : 0.028;
          at.position.set(Math.cos(angle) * (R + t / 2), w * 0.21 + 0.014 + long / 2, Math.sin(angle) * (R + t / 2));
          at.rotation.y = -angle;
          at.scale.y = long;
          at.updateMatrix();
          marks.setMatrixAt(k, at.matrix);
        }
        trash.push(marks);
        spin.add(marks);
        const strips = [p.outer, p.inner].map((profile) => {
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

      // The spark at the centre: the emblem's four-point star, cut as a jewel. Each arm is two facets a side, meeting at a raised centre.
      const rim = Array.from({ length: 8 }, (_, k) => {
        const angle = (k * TAU) / 8, r = k % 2 ? 0.17 : 0.66;
        return [Math.cos(angle) * r, Math.sin(angle) * r, 0];
      });
      const facets = rim.flatMap((p, k) => {
        const q = rim[(k + 1) % 8];
        return [...p, ...q, 0, 0, 0.2, ...q, ...p, 0, 0, -0.2];
      });
      const star = keep(new T.BufferGeometry());
      star.setAttribute("position", new T.Float32BufferAttribute(facets, 3));
      star.computeVertexNormals();
      const core = new T.Mesh(star, keep(new T.MeshPhysicalMaterial({ color: 0xff9a8b, emissive: 0xfb7185, emissiveIntensity: 0.3, metalness: 0.92, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.04 })));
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
    }, () => {}); // The file did not arrive: as without WebGL, the page reads the same.

    return () => {
      gone = true;
      dispose?.();
    };
  }, []);

  return <canvas ref={canvas} role="img" aria-label={label} className={className} style={{ opacity: 0, transition: "opacity 1.2s ease" }} />;
}
