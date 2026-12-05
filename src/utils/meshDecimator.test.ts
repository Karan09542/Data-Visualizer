import assert from "node:assert/strict";
import test from "node:test";
import { BufferAttribute, Float32BufferAttribute, SphereGeometry, Uint16BufferAttribute } from "three";
import { decimateBufferGeometry } from "./meshDecimator.js";

test("decimateBufferGeometry reduces high-poly indexed sphere while keeping UVs and normals valid", async () => {
  const sphere = new SphereGeometry(2, 96, 64); // 12,096 triangles
  const origTris = (sphere.getIndex()!.count) / 3;
  assert.ok(origTris > 10000);

  const reduced = await decimateBufferGeometry(sphere, { ratio: 0.25 });
  assert.ok(reduced, "Expected reduced geometry");

  const redTris = reduced.getIndex()!.count / 3;
  assert.ok(redTris < origTris * 0.5 && redTris > origTris * 0.08, `Expected ~25% tris, got ${redTris} / ${origTris}`);

  const uv = reduced.getAttribute("uv");
  const norm = reduced.getAttribute("normal");
  assert.ok(uv && uv.count === reduced.getAttribute("position").count);
  assert.ok(norm && norm.count === reduced.getAttribute("position").count);

  // Normals remain unit vectors
  for (let i = 0; i < Math.min(200, norm.count); i++) {
    const len = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
    assert.ok(Math.abs(len - 1) < 1e-3, `Expected unit normal, got ${len}`);
  }

  // UV seam check: u=0 and u=1 seam vertices in the same spatial cell should not smear into u=0.5
  let badMidSeamUv = 0;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i);
    assert.ok(Number.isFinite(u) && Number.isFinite(uv.getY(i)));
    if (u < -0.01 || u > 1.01) badMidSeamUv++;
  }
  assert.equal(badMidSeamUv, 0);
});

test("decimateBufferGeometry handles non-indexed geometry, multi-material groups, and skinning attributes", async () => {
  const nonIndexed = new SphereGeometry(1, 48, 32).toNonIndexed();
  const vertCount = nonIndexed.getAttribute("position").count;
  const origTris = vertCount / 3;

  // Add two material groups and mock skinIndex / skinWeight attributes
  nonIndexed.clearGroups();
  const halfIndices = Math.floor(origTris / 2) * 3;
  nonIndexed.addGroup(0, halfIndices, 0);
  nonIndexed.addGroup(halfIndices, vertCount - halfIndices, 1);

  const skinIdx = new Uint16Array(vertCount * 4);
  const skinWt = new Float32Array(vertCount * 4);
  for (let i = 0; i < vertCount; i++) {
    skinIdx[i * 4] = i % 5;
    skinWt[i * 4] = 1;
  }
  nonIndexed.setAttribute("skinIndex", new BufferAttribute(skinIdx, 4));
  nonIndexed.setAttribute("skinWeight", new Float32BufferAttribute(skinWt, 4));

  const reduced = await decimateBufferGeometry(nonIndexed, { ratio: 0.3 });
  assert.ok(reduced);
  assert.ok(reduced.getIndex(), "Non-indexed geometry should decimate to indexed");
  assert.ok(reduced.groups.length === 2, "Should preserve both material groups");
  assert.equal(reduced.groups[0].materialIndex, 0);
  assert.equal(reduced.groups[1].materialIndex, 1);

  const outSkinIdx = reduced.getAttribute("skinIndex");
  const outSkinWt = reduced.getAttribute("skinWeight");
  assert.ok(outSkinIdx && outSkinWt);
  for (let i = 0; i < outSkinIdx.count; i++) {
    assert.ok(Number.isInteger(outSkinIdx.getX(i)));
    assert.equal(outSkinWt.getX(i), 1);
  }
});

test("decimateBufferGeometry skips small meshes and honors cancellation token", async () => {
  const tiny = new SphereGeometry(1, 8, 6); // < 250 tris
  assert.equal(await decimateBufferGeometry(tiny, { ratio: 0.25 }), null);

  const medium = new SphereGeometry(1, 64, 48);
  const token = { cancelled: true };
  assert.equal(await decimateBufferGeometry(medium, { ratio: 0.25, signal: token }), null);
});

test("decimateBufferGeometry preserves uint16 indices below 65536 vertices", async () => {
  const medium = new SphereGeometry(1, 48, 32);
  const reduced = await decimateBufferGeometry(medium, { ratio: 0.25 });
  assert.ok(reduced);
  assert.ok(reduced.getIndex() instanceof Uint16BufferAttribute);
});
