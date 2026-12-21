import * as THREE from 'three';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setSize(1280, 720);
document.body.appendChild(renderer.domElement);

const steps = ['BRIEF', 'BUILD', 'INSPECT'];
steps.forEach((step, index) => {
  const geometry = new THREE.BoxGeometry(1.6, 0.8, 0.12);
  const material = new THREE.MeshBasicMaterial({ color: index === 1 ? 0xc7f36b : 0x536158 });
  const block = new THREE.Mesh(geometry, material);
  block.position.x = (index - 1) * 2.2;
  scene.add(block);
});

camera.position.z = 8;
renderer.render(scene, camera);
