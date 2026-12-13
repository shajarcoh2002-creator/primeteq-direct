import { ComingSoon } from "@/components/ComingSoon";
import { getDict, getLang } from "@/i18n/server";
import { buyEnabled, getCatalog } from "@/lib/inventory-api";
import BuyCatalog from "./BuyCatalog";
export async function generateMetadata() {
  return {
    title: buyEnabled()
      ? (await getLang()) === "es"
        ? "Comprar y reservar"
        : "Browse and reserve"
      : (await getDict()).meta.buy,
  };
}
export default async function BuyPage() {
  const t = await getDict();
  if (!buyEnabled())
    return (
      <ComingSoon
        title={
          <>
            {t.soon.titleA} <span className="text-brand">{t.soon.titleB}</span>.
          </>
        }
        body={t.soon.body}
      />
    );
  const catalog = await getCatalog().catch(() => null);
  if (!catalog) {
    const es = (await getLang()) === "es";
    return (
      <section className="mx-auto max-w-4xl px-5 py-20">
        <h1 className="text-3xl font-extrabold">
          {es
            ? "El catálogo no está disponible por el momento"
            : "The catalog is temporarily unavailable"}
        </h1>
        <p className="mt-4 text-muted">
          {es
            ? "Intenta de nuevo en unos minutos. No se ha creado ninguna reserva."
            : "Please try again in a few minutes. No reservation has been created."}
        </p>
        <a href="/buy" className="btn btn-primary mt-6">
          {es ? "Intentar de nuevo" : "Try again"}
        </a>
      </section>
    );
  }
  return <BuyCatalog catalog={catalog} />;
}
