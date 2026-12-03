import type { LocationSnapshot } from '@/domain/location/location';
import type { LocationRepository } from '@/domain/location/location-repository';
import { locationNotFound } from './errors';

export class GetLocation {
  constructor(private readonly locations: LocationRepository) {}

  async execute(id: string): Promise<LocationSnapshot> {
    const location = await this.locations.findById(id);
    if (!location) throw locationNotFound();
    return location.toSnapshot();
  }
}
