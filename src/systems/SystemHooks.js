/**
 * Modular extension registry for Phase 2+ features.
 * Future Weather, Traffic, and Fuel modules register cleanly here without touching
 * Phase 1 physics, world generation, or HUD internals.
 *
 * Hook contract:
 *   system = {
 *     id: 'weather' | 'traffic' | 'fuel' | string,
 *     init(context) {},
 *     update(dt, context) {},
 *     reset() {},
 *   }
 */
export class SystemRegistry {
  constructor() {
    this.systems = new Map();
    // Shared read/write modulation bus read by VehiclePhysics, WorldBuilder, and HUD
    this.state = {
      weather: {
        name: 'clear_day',
        gripMultiplier: 1.0,
        headlightsOn: false,
        rainIntensity: 0.0,
        visibilityMultiplier: 1.0,
      },
      fuel: {
        enabled: false,
        liters: 45,
        capacity: 45,
        lowFuel: false,
      },
      traffic: {
        enabled: false,
        activeVehicles: 0,
      },
    };
  }

  register(system, context) {
    if (!system || !system.id) {
      throw new Error('System must define a unique id');
    }
    this.systems.set(system.id, system);
    if (typeof system.init === 'function') {
      system.init(context);
    }
  }

  unregister(id) {
    this.systems.delete(id);
  }

  update(dt, context) {
    for (const system of this.systems.values()) {
      if (typeof system.update === 'function') {
        system.update(dt, context);
      }
    }
  }

  reset() {
    for (const system of this.systems.values()) {
      if (typeof system.reset === 'function') {
        system.reset();
      }
    }
  }
}
