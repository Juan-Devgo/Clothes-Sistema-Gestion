import {
  Location,
  type CreateLocationInput,
  type LocationSnapshot,
} from '@/domain/location/location';
import type { LocationRepository } from '@/domain/location/location-repository';
import type { Clock, IdGenerator } from '@/domain/shared/ports';
import { withLocationConflicts } from './errors';

export class CreateLocation {
  constructor(
    private readonly locations: LocationRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(input: CreateLocationInput): Promise<LocationSnapshot> {
    const location = Location.create(input, { id: this.ids.next(), now: this.clock.now() });

    await withLocationConflicts(() => this.locations.save(location));

    return location.toSnapshot();
  }
}
