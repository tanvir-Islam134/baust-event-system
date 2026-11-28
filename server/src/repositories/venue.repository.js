import { BaseRepository } from './base.repository.js';

export const DEFAULT_BAUST_VENUES = [
  {
    id: 'central-auditorium-baust',
    name: 'Central Auditorium, BAUST',
    building: 'Central Complex',
    roomNumber: 'Main Hall',
    maxCapacity: 450,
    notes: 'Main university auditorium equipped with stage, projector, and sound system.',
    isActive: true,
  },
  {
    id: 'central-ground-baust',
    name: 'Central Ground, BAUST',
    building: 'Main Campus',
    roomNumber: 'Open Ground',
    maxCapacity: 1000,
    notes: 'Outdoor field for university festivals, fairs, concerts, and sports ceremonies.',
    isActive: true,
  },
  {
    id: 'student-center-auditorium',
    name: 'Student Center Auditorium',
    building: 'Student Center',
    roomNumber: 'Hall 101',
    maxCapacity: 180,
    notes: 'Multi-purpose student center venue suitable for cultural and club showcases.',
    isActive: true,
  },
  {
    id: 'ab1-seminar-hall-101',
    name: 'Academic Building 1 - Seminar Hall (Room 101)',
    building: 'Academic Building 1',
    roomNumber: '101',
    maxCapacity: 120,
    notes: 'Tiered seminar hall with multimedia projection and podium audio.',
    isActive: true,
  },
  {
    id: 'ab2-conference-room-304',
    name: 'Academic Building 2 - Room 304',
    building: 'Academic Building 2',
    roomNumber: '304',
    maxCapacity: 80,
    notes: 'Air-conditioned lecture and workshop room.',
    isActive: true,
  },
  {
    id: 'cse-programming-lab-1',
    name: 'CSE Programming Lab 1 (Room 201)',
    building: 'Engineering Building',
    roomNumber: '201',
    maxCapacity: 60,
    notes: 'Workstation computer lab for coding contests, hackathons, and technical sessions.',
    isActive: true,
  },
  {
    id: 'cse-programming-lab-2',
    name: 'CSE Programming Lab 2 (Room 202)',
    building: 'Engineering Building',
    roomNumber: '202',
    maxCapacity: 60,
    notes: 'Secondary workstation lab with LAN connectivity.',
    isActive: true,
  },
  {
    id: 'eee-innovation-hall-305',
    name: 'EEE Innovation Hall (Room 305)',
    building: 'Engineering Building',
    roomNumber: '305',
    maxCapacity: 100,
    notes: 'Hardware demo and robotics exhibition hall.',
    isActive: true,
  },
  {
    id: 'bba-seminar-room-402',
    name: 'BBA Seminar Room (Room 402)',
    building: 'Academic Building 1',
    roomNumber: '402',
    maxCapacity: 90,
    notes: 'Business case study and leadership presentation hall.',
    isActive: true,
  },
];

const normalizeVenueKey = (name) =>
  String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

const slugifyVenueId = (name) =>
  normalizeVenueKey(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || `venue-${Date.now()}`;

/**
 * Repository for managing campus rooms and venues with admin-defined maximum seating capacities.
 */
export class VenueRepository extends BaseRepository {
  constructor() {
    super('venues');
  }

  /**
   * Seed initial official BAUST rooms once when the `venues` collection is created for the first time.
   */
  async seedDefaultVenuesIfNeeded() {
    try {
      const seedMarkerRef = this.db.collection('system_metadata').doc('venues_seeded');
      const markerDoc = await seedMarkerRef.get();
      if (markerDoc.exists) {
        return;
      }

      const now = new Date();
      await Promise.all(
        DEFAULT_BAUST_VENUES.map((venue) =>
          this.create(
            {
              ...venue,
              createdAt: now,
              updatedAt: now,
            },
            venue.id
          )
        )
      );
      await seedMarkerRef.set({ seeded: true, count: DEFAULT_BAUST_VENUES.length, seededAt: now });
    } catch (err) {
      console.warn('[VenueRepository] Default venue seed skipped:', err.message);
    }
  }

  /**
   * Fetch all venues (seeding defaults on initial run), sorted alphabetically by name.
   * @param {{ includeInactive?: boolean }} options
   */
  async findAllSorted({ includeInactive = false } = {}) {
    let all = await this.findAll();

    if (!all || all.length === 0) {
      await this.seedDefaultVenuesIfNeeded();
      all = await this.findAll();
    }

    const filtered = (all || []).filter((v) => includeInactive || v.isActive !== false);

    return filtered.sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' })
    );
  }

  /**
   * Look up a venue by normalized case-insensitive name.
   * @param {string} name
   */
  async findByName(name) {
    const key = normalizeVenueKey(name);
    if (!key) return null;
    const all = await this.findAllSorted({ includeInactive: true });
    return all.find((v) => normalizeVenueKey(v.name) === key) || null;
  }

  /**
   * Resolve a venue either by explicit `venueId` or by case-insensitive `venueName`.
   * @param {string|null} venueId
   * @param {string|null} venueName
   */
  async resolveVenue(venueId = null, venueName = null) {
    if (venueId) {
      const byId = await this.findById(String(venueId).trim());
      if (byId) return byId;
    }
    if (venueName) {
      return this.findByName(venueName);
    }
    return null;
  }

  /**
   * Create a new room/venue with a deterministic readable ID if available.
   * @param {Object} data
   */
  async createVenue(data) {
    const now = new Date();
    const baseId = slugifyVenueId(data.name);
    const existingById = await this.findById(baseId);
    const id = existingById ? `${baseId}-${Date.now().toString().slice(-5)}` : baseId;

    return this.create(
      {
        ...data,
        maxCapacity: Number(data.maxCapacity),
        isActive: data.isActive !== false,
        createdAt: now,
        updatedAt: now,
      },
      id
    );
  }

  /**
   * Update an existing room/venue document.
   * @param {string} id
   * @param {Object} data
   */
  async updateVenue(id, data) {
    const payload = {
      ...data,
      updatedAt: new Date(),
    };
    if (payload.maxCapacity !== undefined) {
      payload.maxCapacity = Number(payload.maxCapacity);
    }
    return this.update(id, payload);
  }
}

export const venueRepository = new VenueRepository();
export { normalizeVenueKey };
