/**
 * Step 32 — production chunking rules. Run: npm.cmd test
 */

import test from 'node:test'
import assert from 'node:assert/strict'

import { vendorChunk } from '../../vite.chunks.js'

const win = (pkg, file = 'index.js') => `C:\\app\\frontend\\node_modules\\${pkg.replace(/\//g, '\\')}\\${file}`
const nix = (pkg, file = 'index.js') => `/app/frontend/node_modules/${pkg}/${file}`

test('3D and chart libraries get their own vendor chunks on Windows and POSIX paths', () => {
  for (const p of [win, nix]) {
    assert.equal(vendorChunk(p('three', 'build/three.module.js')), 'vendor-three')
    assert.equal(vendorChunk(p('@react-three/fiber', 'dist/index.js')), 'vendor-r3f')
    assert.equal(vendorChunk(p('@react-three/drei', 'core/Environment.js')), 'vendor-r3f')
    assert.equal(vendorChunk(p('three-stdlib', 'objects/Reflector.js')), 'vendor-r3f')
    assert.equal(vendorChunk(p('react-reconciler', 'cjs/x.js')), 'vendor-r3f')
    assert.equal(vendorChunk(p('recharts', 'es6/index.js')), 'vendor-charts')
    assert.equal(vendorChunk(p('d3-scale', 'src/linear.js')), 'vendor-charts')
  }
})

test('libraries the entry shares are never moved into a lazy vendor chunk', () => {
  for (const pkg of ['react', 'react-dom', 'scheduler', 'zustand', 'axios', 'react-router', 'react-router-dom',
    '@tanstack/react-query', 'lucide-react', 'clsx', 'lodash', 'react-transition-group']) {
    assert.equal(vendorChunk(win(pkg)), undefined, pkg)
    assert.equal(vendorChunk(nix(pkg, 'esm/vanilla.mjs')), undefined, pkg)
  }
})

test('package names that merely start like a 3D package are not captured', () => {
  assert.equal(vendorChunk(nix('three-something-else')), undefined)
  assert.equal(vendorChunk(nix('threejs-helpers')), undefined)
})

test('application source is never vendor-chunked', () => {
  assert.equal(vendorChunk('C:\\app\\frontend\\src\\components\\Dashboard\\HeroVault.jsx'), undefined)
  assert.equal(vendorChunk('/app/frontend/src/pages/DashboardPage.jsx'), undefined)
})
