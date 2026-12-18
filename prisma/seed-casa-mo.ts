import "dotenv/config";
import {
  PrismaClient,
  Role,
  PropertyType,
  PropertyStatus,
  RoomType,
  ImageCategory,
} from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

// Idempotent seed for the real house (Casa M&O). Safe to run repeatedly:
// it only touches the property with slug `casa-mo` and its rooms/images.
// Re-runs are CREATE-ONLY: existing rows are never overwritten, so owner edits
// made from the dashboard (title, description, status, prices, images) survive.
// New rows are created as DRAFT with pricePerNight 0; the owner sets the price
// and activates the listing from /dashboard.

function resolveDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url || url.trim() === "") {
    throw new Error("DATABASE_URL environment variable is not set. Define it in .env before running the seed.");
  }
  return url;
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: resolveDatabaseUrl() }),
});

const SLUG = "casa-mo";

interface ImageSeed {
  url: string;
  alt: string;
  category: ImageCategory;
  order: number;
  isCover: boolean;
}

const propertyImages: ImageSeed[] = [
  { url: "/world/stop-0-exterior.webp", alt: "Fachada e exterior da Casa M&O, em Parede", category: ImageCategory.EXTERIOR, order: 0, isCover: true },
  { url: "/world/stop-1-sala.webp", alt: "Sala de estar da Casa M&O", category: ImageCategory.SALA, order: 1, isCover: false },
  { url: "/world/stop-2-cocina.webp", alt: "Cozinha da Casa M&O", category: ImageCategory.COZINHA, order: 2, isCover: false },
  { url: "/world/stop-6-banho.webp", alt: "Casa de banho da Casa M&O", category: ImageCategory.CASA_DE_BANHO, order: 3, isCover: false },
  { url: "/world/stop-7-balcao.webp", alt: "Varanda da Casa M&O", category: ImageCategory.VARANDA, order: 4, isCover: false },
  { url: "/world/stop-8-praia.webp", alt: "Praia de Parede, a 400 m da Casa M&O", category: ImageCategory.EXTERIOR, order: 5, isCover: false },
];

interface RoomSeed {
  name: string;
  description: string;
  type: RoomType;
  maxGuests: number;
  bedrooms: number;
  bathrooms: number;
  beds: number;
  bedsList: string | null;
  bathroomType: string | null;
  order: number;
  image: ImageSeed | null;
}

const rooms: RoomSeed[] = [
  {
    name: "Casa completa",
    description: "Reserve a casa inteira: 4 quartos, 2 casas de banho, cozinha, sala, pátio, varanda, piscina e churrasqueira.",
    type: RoomType.ENTIRE_PLACE,
    maxGuests: 10,
    bedrooms: 4,
    bathrooms: 2,
    beds: 7,
    bedsList: "1 cama de casal + 3 quartos com 2 camas de solteiro",
    bathroomType: null,
    order: 0,
    image: null,
  },
  {
    name: "Quarto 1",
    description: "Quarto com cama de casal.",
    type: RoomType.DOUBLE,
    maxGuests: 2,
    bedrooms: 1,
    bathrooms: 0,
    beds: 1,
    bedsList: "1 cama de casal",
    bathroomType: "shared",
    order: 1,
    image: { url: "/world/stop-3-quarto-1.webp", alt: "Quarto 1 com cama de casal", category: ImageCategory.QUARTO, order: 0, isCover: true },
  },
  {
    name: "Quarto 2",
    description: "Quarto com duas camas de solteiro.",
    type: RoomType.TWIN,
    maxGuests: 2,
    bedrooms: 1,
    bathrooms: 0,
    beds: 2,
    bedsList: "2 camas de solteiro",
    bathroomType: "shared",
    order: 2,
    image: { url: "/world/stop-4-quarto-2.webp", alt: "Quarto 2 com duas camas de solteiro", category: ImageCategory.QUARTO, order: 0, isCover: true },
  },
  {
    name: "Quarto 3",
    description: "Quarto com duas camas de solteiro.",
    type: RoomType.TWIN,
    maxGuests: 2,
    bedrooms: 1,
    bathrooms: 0,
    beds: 2,
    bedsList: "2 camas de solteiro",
    bathroomType: "shared",
    order: 3,
    image: { url: "/world/stop-5-quarto-3.webp", alt: "Quarto 3 com duas camas de solteiro", category: ImageCategory.QUARTO, order: 0, isCover: true },
  },
  {
    name: "Quarto 4",
    description: "Quarto com duas camas de solteiro.",
    type: RoomType.TWIN,
    maxGuests: 2,
    bedrooms: 1,
    bathrooms: 0,
    beds: 2,
    bedsList: "2 camas de solteiro",
    bathroomType: "shared",
    order: 4,
    image: null,
  },
];

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.FORCE_SEED_CASA_MO !== "1") {
    throw new Error(
      "Refusing to run the Casa M&O seed with NODE_ENV=production. Set FORCE_SEED_CASA_MO=1 to override."
    );
  }

  console.log("🏠 Seeding Casa M&O...");

  const owner = await prisma.user.findFirst({
    where: { role: Role.OWNER },
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true },
  });
  if (!owner) {
    throw new Error("No OWNER user found. Create the owner account (or run the base seed) before seeding Casa M&O.");
  }

  const description =
    "A Casa M&O fica em Parede, Cascais, a 400 m da praia. Tem dois pisos, 4 quartos, 2 casas de banho, cozinha, sala, " +
    "pátio frontal, varanda, lavandaria, churrasqueira e piscina. Acomoda até 10 hóspedes. " +
    "Os cães Olaf e Mel fazem parte da casa.";

  const fields = {
    title: "Casa M&O",
    description,
    type: PropertyType.HOUSE,
    address: "Parede, Cascais",
    city: "Parede",
    country: "Portugal",
    maxGuests: 10,
    bedrooms: 4,
    bathrooms: 2,
    beds: 7,
    area: 400,
    floors: 2,
    hasRooms: true,
    bedsConfig: "1 cama de casal + 3 quartos com 2 camas de solteiro",
  };

  const existing = await prisma.property.findUnique({ where: { slug: SLUG }, select: { id: true } });
  const property = existing
    ? await prisma.property.findUniqueOrThrow({ where: { slug: SLUG } }) // CREATE-ONLY: never overwrite owner edits
    : await prisma.property.create({
        data: {
          ...fields,
          slug: SLUG,
          ownerId: owner.id,
          status: PropertyStatus.DRAFT, // OWNER: set prices and activate from /dashboard
          pricePerNight: 0, // OWNER: set from /dashboard
        },
      });
  console.log(`${existing ? "♻️  kept" : "✅ created (DRAFT)"} property ${property.slug} (${property.id})`);

  let imagesCreated = 0;
  for (const img of propertyImages) {
    const found = await prisma.propertyImage.findFirst({ where: { propertyId: property.id, url: img.url }, select: { id: true } });
    if (found) {
      // CREATE-ONLY: leave existing image rows untouched
    } else {
      await prisma.propertyImage.create({
        data: { ...img, propertyId: property.id, publicId: `casa-mo/${img.url.split("/").pop()}` },
      });
      imagesCreated++;
    }
  }
  console.log(`🖼️  property images: ${imagesCreated} created, ${propertyImages.length - imagesCreated} existing kept`);

  let roomsCreated = 0;
  let roomImagesCreated = 0;
  for (const { image, ...room } of rooms) {
    const found = await prisma.room.findFirst({ where: { propertyId: property.id, name: room.name }, select: { id: true } });
    let roomId: string;
    if (found) {
      // CREATE-ONLY: never overwrite owner edits on an existing room
      roomId = found.id;
    } else {
      const created = await prisma.room.create({
        data: { ...room, propertyId: property.id, pricePerNight: 0 }, // OWNER: set from /dashboard
        select: { id: true },
      });
      roomId = created.id;
      roomsCreated++;
    }

    if (image) {
      const foundImg = await prisma.roomImage.findFirst({ where: { roomId, url: image.url }, select: { id: true } });
      if (foundImg) {
        // CREATE-ONLY: leave existing image rows untouched
      } else {
        await prisma.roomImage.create({
          data: { ...image, roomId, publicId: `casa-mo/${image.url.split("/").pop()}` },
        });
        roomImagesCreated++;
      }
    }
  }
  console.log(`🛏️  rooms: ${roomsCreated} created, ${rooms.length - roomsCreated} existing kept; room images created: ${roomImagesCreated}`);

  const [roomCount, propImgCount, roomImgCount] = await Promise.all([
    prisma.room.count({ where: { propertyId: property.id } }),
    prisma.propertyImage.count({ where: { propertyId: property.id } }),
    prisma.roomImage.count({ where: { room: { propertyId: property.id } } }),
  ]);
  console.log(`📊 totals: rooms=${roomCount} propertyImages=${propImgCount} roomImages=${roomImgCount}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
