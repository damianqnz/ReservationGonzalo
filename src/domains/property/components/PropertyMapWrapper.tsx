"use client";

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import type { PropertyMapProps } from "./PropertyMap";

function MapLoading() {
  const t = useTranslations("Property.map");
  return (
    <div className="h-[250px] sm:h-[400px] bg-white/5 rounded-xl animate-pulse flex items-center justify-center">
      <span className="text-text-muted text-sm">{t("loading")}</span>
    </div>
  );
}

const PropertyMap = dynamic(() => import("./PropertyMap"), {
  ssr: false,
  loading: MapLoading,
});

export default function PropertyMapWrapper(props: PropertyMapProps) {
  return <PropertyMap {...props} />;
}
