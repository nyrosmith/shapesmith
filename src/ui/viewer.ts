import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Part } from '../core/geometry';

// same hues as the 2D markings: cutter = cutting edge (blue), stamp = imprint (caramel)
// bottle cap: the lid dark, the content in a second colour
const COLORS: Record<string, [number, number]> = { ausstecher: [0x2f6fb0, 0x5a93d0], stempel: [0xc8904a, 0xd8a868], Deckel: [0x3a3a3c, 0x55555a], Logo: [0x2f7fd0, 0x5aa0e8],
  // laser box: wood, the lid a shade darker, the engraving burnt
  holz1: [0xd9b88a, 0xc9a67a], holz2: [0xc49a66, 0xb48a58], holz3: [0xe6cba2, 0xd6b88c], gravur: [0x4a2a12, 0x3a200c] };

export class Viewer {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.1, 5000);
  private controls: OrbitControls;
  private group = new THREE.Group();
  private grid?: THREE.GridHelper;
  private lastSpan = 0;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    host.appendChild(this.renderer.domElement);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    // render on demand instead of a permanent loop (saves CPU/battery while idle)
    this.controls.addEventListener('change', () => this.render());

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f72, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.8);
    sun.position.set(80, -120, 200);
    this.scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, 0.5);
    fill.position.set(-100, 80, 60);
    this.scene.add(fill);
    this.scene.add(this.group);

    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  private frame = 0;
  private render() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.renderer.render(this.scene, this.camera));
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  /**
   * a square picture of the parts (PNG, transparent background, no grid) from the usual angle,
   * also while the 3D view is hidden. Rendered and read in one go: without preserveDrawingBuffer the
   * canvas is only valid until the browser composites.
   */
  snapshot(size = 512): Promise<Blob | null> {
    const box = new THREE.Box3().setFromObject(this.group);
    if (box.isEmpty()) return Promise.resolve(null);
    const center = box.getCenter(new THREE.Vector3());
    const span = Math.max(...box.getSize(new THREE.Vector3()).toArray());
    const old = { size: this.renderer.getSize(new THREE.Vector2()), ratio: this.renderer.getPixelRatio(), pos: this.camera.position.clone(), aspect: this.camera.aspect, near: this.camera.near, far: this.camera.far };
    const grid = this.grid?.visible;
    if (this.grid) this.grid.visible = false;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(size, size, false);
    this.camera.aspect = 1;
    this.camera.position.set(center.x + span * 0.9, center.y - span * 1.5, center.z + span * 1.4);
    this.camera.near = span / 100;
    this.camera.far = span * 50;
    this.camera.lookAt(center);
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    const blob = new Promise<Blob | null>((done) => this.renderer.domElement.toBlob(done, 'image/png'));
    // back to the view the user had
    if (this.grid) this.grid.visible = !!grid;
    this.renderer.setPixelRatio(old.ratio);
    this.renderer.setSize(old.size.x, old.size.y, false);
    Object.assign(this.camera, { aspect: old.aspect, near: old.near, far: old.far });
    this.camera.position.copy(old.pos);
    this.camera.lookAt(this.controls.target);
    this.camera.updateProjectionMatrix();
    this.render();
    return blob;
  }

  /**
   * bed: print bed size in mm (centred on the origin), drawn as the grid.
   * flip: show the parts turned over (a bottle cap prints with its outside on the bed)
   */
  show(parts: Part[], gridColor: number, bed: [number, number], dark = false, flip = false) {
    for (const child of [...this.group.children]) {
      const m = child as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      this.group.remove(m);
    }
    const box = new THREE.Box3();
    parts.forEach((part) => {
      const geo = new THREE.BufferGeometry();
      // un-index so flat shading looks crisp on the vertical blade walls
      geo.setAttribute('position', new THREE.BufferAttribute(part.mesh.positions, 3));
      geo.setIndex(new THREE.BufferAttribute(part.mesh.indices, 1));
      const flat = geo.toNonIndexed();
      geo.dispose();
      flat.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ color: (COLORS[part.name] ?? COLORS.stempel)[dark ? 1 : 0], roughness: 0.55, metalness: 0.05, flatShading: true });
      const mesh = new THREE.Mesh(flat, mat);
      this.group.add(mesh);
      flat.computeBoundingBox();
      box.union(flat.boundingBox!);
    });
    if (box.isEmpty()) return;
    // turned over about the y axis, lying on the grid again: the outside up, reading the right way
    this.group.rotation.y = flip ? Math.PI : 0;
    this.group.position.z = flip ? box.max.z : 0;
    if (flip) box.set(new THREE.Vector3(-box.max.x, box.min.y, 0), new THREE.Vector3(-box.min.x, box.max.y, box.max.z - box.min.z));

    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z);

    if (this.grid) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
    }
    // the grid is the print bed: 10 mm cells, so the user sees at once whether the parts fit
    const gridSize = Math.ceil(Math.max(bed[0], bed[1]) / 10) * 10;
    this.grid = new THREE.GridHelper(gridSize, gridSize / 10, gridColor, gridColor);
    this.grid.rotation.x = Math.PI / 2;
    this.grid.position.set(0, 0, -0.01);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.35;
    this.scene.add(this.grid);

    // refit the camera only when the overall size changed noticeably
    if (Math.abs(span - this.lastSpan) / Math.max(span, 1) > 0.25) {
      this.lastSpan = span;
      this.controls.target.copy(center);
      this.camera.position.set(center.x + span * 0.9, center.y - span * 1.5, center.z + span * 1.4);
      this.camera.near = span / 100;
      this.camera.far = span * 50;
      this.camera.updateProjectionMatrix();
      this.controls.update();
    }
    this.render();
  }
}
