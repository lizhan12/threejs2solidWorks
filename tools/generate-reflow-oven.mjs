/**
 * 程序化生成 MES / SMT 产线设备模型：回流焊炉（Reflow Oven）。
 * 建模单位：1 Three.js 单位 = 100 mm，与内置 NXTR 贴片机保持一致。
 * 输出：src/objects/reflow-oven.glb
 */
import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer()
        .then((buffer) => {
          this.result = buffer;
          this.onloadend?.();
        })
        .catch((err) => this.onerror?.(err));
    }
  };
}

const scene = new THREE.Scene();
scene.name = 'ReflowOven';

const material = (color, metalness = 0.25, roughness = 0.55) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness });

const shell = material(0x8b9bb4);
const dark = material(0x36404e);
const panel = material(0x2f6fb5);
const steel = material(0xb8c0cc, 0.55, 0.3);
const warn = material(0xff8c1a, 0.1, 0.4);
const belt = material(0x222a35, 0.05, 0.85);

function part(geometry, mat, name, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = name;
  mesh.position.set(x, y, z);
  scene.add(mesh);
  return mesh;
}

function box(w, h, d, mat, name, x, y, z) {
  return part(new THREE.BoxGeometry(w, h, d), mat, name, x, y, z);
}

// 炉体主隧道：3000 × 700 × 1200 mm
box(30, 7, 12, shell, 'TunnelBody', 0, 7.5, 0);
// 上下深色包边
box(30.2, 0.5, 12.2, dark, 'TopTrim', 0, 11.25, 0);
box(30.2, 0.5, 12.2, dark, 'BottomTrim', 0, 3.75, 0);
// 前后观察窗（传送带入口）
box(22, 1.4, 0.25, dark, 'FrontWindow', 0, 7.6, 6.1);
box(22, 1.4, 0.25, dark, 'BackWindow', 0, 7.6, -6.1);
// 传送带进出口平台
box(3.2, 0.35, 3, belt, 'InletBelt', 16.6, 4.2, 0);
box(3.2, 0.35, 3, belt, 'OutletBelt', -16.6, 4.2, 0);

// 控制柜（炉体左端）
box(4, 9, 10, shell, 'ControlCabinet', -16.5, 4.5, 0);
box(0.3, 3.2, 5.6, dark, 'CabinetFace', -18.6, 6, 0);
box(0.15, 1.5, 3.4, panel, 'Display', -18.8, 6.4, 0);
box(0.15, 0.35, 0.35, warn, 'StatusLamp', -18.8, 8.2, -2);
box(0.15, 0.35, 0.35, panel, 'StartButton', -18.8, 8.2, 0);

// 支腿：6 根
for (const x of [-12, 0, 12]) {
  for (const z of [-4.6, 4.6]) {
    box(1.2, 4, 1.2, dark, `Leg_${x}_${z}`, x, 2, z);
  }
}

// 顶部排气筒
for (const x of [-9, 0, 9]) {
  part(new THREE.CylinderGeometry(1, 1, 2.6, 20), steel, `Exhaust_${x}`, x, 13.3, 0);
}
// 机身铭牌色条
box(0.2, 0.6, 9, panel, 'BrandStripe', 15.1, 9.4, 0);

scene.updateMatrixWorld(true);

const exporter = new GLTFExporter();
const glb = await exporter.parseAsync(scene, { binary: true });
const output = resolve(dirname(fileURLToPath(import.meta.url)), '../src/objects/reflow-oven.glb');
writeFileSync(output, Buffer.from(glb));

const bounds = new THREE.Box3().setFromObject(scene);
const size = bounds.getSize(new THREE.Vector3());
console.log(
  `已生成 ${output}\n` +
    `包围盒：${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)} 单位 ` +
    `(${Math.round(size.x * 100)} × ${Math.round(size.y * 100)} × ${Math.round(size.z * 100)} mm)` +
    ` · ${(glb.byteLength / 1024).toFixed(1)} KB`,
);
