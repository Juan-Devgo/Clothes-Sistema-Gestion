import * as z from 'zod';
import type { Container } from '@/container';
import { EVENT_LIST } from '@/domain/event/event';
import { resourceRoutes, shape } from './crud';

const createBody = z.object({
  name: shape.text,
  description: shape.text,
  validFrom: shape.text,
  validTo: shape.text,
});

export function eventRoutes(events: Container['events']) {
  return resourceRoutes(events, {
    list: EVENT_LIST,
    create: createBody,
    update: createBody.partial(),
    bulk: events,
  });
}
