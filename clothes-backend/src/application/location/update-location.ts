import type { LocationSnapshot, UpdateLocationInput } from '@/domain/location/location';
import type { LocationRepository } from '@/domain/location/location-repository';
import type { Clock } from '@/domain/shared/ports';
import { locationNotFound, withLocationConflicts } from './errors';

export class UpdateLocation {
  constructor(
    private readonly locations: LocationRepository,
    private readonly clock: Clock,
  ) {}

  async execute(id: string, changes: UpdateLocationInput): Promise<LocationSnapshot> {
    const current = await this.locations.findById(id);
    if (!current) throw locationNotFound();

    const updated = current.update(changes, this.clock.now());

    await withLocationConflicts(() => this.locations.save(updated));

    return updated.toSnapshot();
  }
}
