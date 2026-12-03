import type { LocationSnapshot } from '@/domain/location/location';
import type { LocationRepository } from '@/domain/location/location-repository';

export class ListLocations {
  constructor(private readonly locations: LocationRepository) {}

  async execute(): Promise<LocationSnapshot[]> {
    return (await this.locations.findAll()).map((location) => location.toSnapshot());
  }
}
