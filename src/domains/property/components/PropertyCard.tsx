import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { getImageUrl } from "@/shared/lib/cloudinary";

interface PropertyCardProps {
  image: string;
  publicId?: string;
  alt: string;
  rating: string;
  name: string;
  location: string;
  price: string;
  slug: string;
  checkIn?: string;
  checkOut?: string;
  guests?: number;
}

export default async function PropertyCard({
  image,
  publicId,
  alt,
  rating,
  name,
  location,
  price,
  slug,
  checkIn,
  checkOut,
  guests,
}: PropertyCardProps) {
  const t = await getTranslations("Property.card");
  // Build URL with optional query parameters
  const query = new URLSearchParams();
  if (checkIn) query.set("checkIn", checkIn);
  if (checkOut) query.set("checkOut", checkOut);
  if (guests) query.set("guests", guests.toString());

  const queryString = query.toString();
  const href = `/property/${slug}${queryString ? `?${queryString}` : ""}`;

  // Resolve image: prefer Cloudinary publicId (contains "/"), otherwise fall back to stored url
  const resolvedImage =
    publicId && publicId.includes("/")
      ? (getImageUrl(publicId, { width: 600, height: 400 }) || image)
      : image;

  return (
    <Link href={href} className="block group">
      <article className="bg-surface rounded-[0.75rem] shadow-soft overflow-hidden cursor-pointer hover:shadow-lg transition-all duration-300">
      <div className="relative h-[200px] overflow-hidden">
        <img
          alt={alt}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          src={resolvedImage}
        />
        <div className="absolute top-3 left-3 bg-surface/90 backdrop-blur px-2.5 py-1 rounded-full flex items-center gap-1 shadow-sm">
          <span
            className="material-symbols-outlined text-[14px] text-accent"
            style={{ fontVariationSettings: "'FILL' 1" }}
          >
            star
          </span>
          <span className="text-[12px] font-bold text-text-main">{rating}</span>
        </div>
      </div>
      <div className="p-5">
        <div className="flex justify-between items-start mb-2">
          <div>
            <h3 className="font-display font-bold text-[18px] text-text-main leading-tight mb-1">
              {name}
            </h3>
            <p className="text-[14px] text-text-muted flex items-center gap-1">
              <span className="material-symbols-outlined text-[14px]">
                location_on
              </span>
              {location}
            </p>
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-white/10 flex items-center justify-between">
          <div className="text-[16px]">
            <span className="font-display font-bold text-text-main">
              {price}
            </span>
            <span className="text-[14px] text-text-muted">{t("perNight")}</span>
          </div>
          <span className="material-symbols-outlined text-primary group-hover:translate-x-1 transition-transform">
            arrow_forward
          </span>
        </div>
      </div>
    </article>
  </Link>
  );
}
