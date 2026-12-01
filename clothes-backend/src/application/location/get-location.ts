import type { LocationSnapshot } from '@/domain/location/location';
import type { LocationRepository } from '@/domain/location/location-repository';
import { locationNotFound } from './errors';

export class GetLocation {
  constructor(private readonly locations: LocationRepository) {}

  execute(id: string): LocationSnapshot {
    const location = this.locations.findById(id);
    if (!location) throw locationNotFound();
    return location.toSnapshot();
  }
}
