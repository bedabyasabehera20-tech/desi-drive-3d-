import './styles/main.css';
import { GameEngine } from './core/GameEngine.js';

const canvas = document.getElementById('game-canvas');
const engine = new GameEngine(canvas);
engine.start();

// Prevent accidental pinch-zoom / double-tap scroll on Android Chrome during active play
document.addEventListener(
  'gesturestart',
  (e) => e.preventDefault(),
  { passive: false }
);
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.target.closest('#tune-drawer')) return;
    e.preventDefault();
  },
  { passive: false }
);
