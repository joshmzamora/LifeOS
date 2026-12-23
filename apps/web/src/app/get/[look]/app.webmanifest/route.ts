import { ICON_IDS, parseIcon } from "@/lib/brand/mark";
import { manifestResponse } from "@/lib/brand/manifest";

export const dynamic = "force-static";
export const dynamicParams = false;
export const generateStaticParams = () => ICON_IDS.map((look) => ({ look }));

export async function GET(_request: Request, { params }: { params: Promise<{ look: string }> }): Promise<Response> {
  const look = parseIcon((await params).look);
  return look ? manifestResponse(look) : new Response(null, { status: 404 });
}
