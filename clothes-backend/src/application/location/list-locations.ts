import type { LocationSnapshot } from '@/domain/location/location';
import type { LocationRepository } from '@/domain/location/location-repository';

export class ListLocations {
  constructor(private readonly locations: LocationRepository) {}

  execute(): LocationSnapshot[] {
    return this.locations.findAll().map((location) => location.toSnapshot());
  }
}
