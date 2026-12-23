/** The website for one Home Screen icon. Its head carries that icon, which is what iPhone adds. */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FrontDoor } from "@/components/front-door";
import { ICON_IDS, parseIcon } from "@/lib/brand/mark";
import { installMetadata } from "@/lib/brand/manifest";

export const dynamicParams = false;
export const generateStaticParams = () => ICON_IDS.map((look) => ({ look }));

export async function generateMetadata({ params }: { params: Promise<{ look: string }> }): Promise<Metadata> {
  const look = parseIcon((await params).look);
  return look ? { title: { absolute: "Pod" }, ...installMetadata(look) } : {};
}

export default async function GetLook({ params }: { params: Promise<{ look: string }> }) {
  const look = parseIcon((await params).look);
  if (!look) notFound();
  return <FrontDoor served={look} />;
}
