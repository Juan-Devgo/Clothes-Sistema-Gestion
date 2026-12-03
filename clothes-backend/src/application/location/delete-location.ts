import type { LocationRepository } from '@/domain/location/location-repository';
import { locationNotFound } from './errors';

/** Los proveedores que la usaban quedan sin ubicación (`ON DELETE SET NULL`) */
export class DeleteLocation {
  constructor(private readonly locations: LocationRepository) {}

  async execute(id: string): Promise<void> {
    if (!(await this.locations.delete(id))) throw locationNotFound();
  }
}
