import type {
  CatalogCategory,
  MaterialCategory,
  SqliteExecutor,
} from "../contracts/types";

export interface MaterialCategoryMeta {
  id: MaterialCategory;
  label: string;
  shortCode: string;
  tabBg: string;
}

export const MATERIAL_CATEGORIES: ReadonlyArray<MaterialCategoryMeta> = [
  { id: "fontaneria", label: "Fontanería", shortCode: "FON", tabBg: "postit-blue text-[#143552]" },
  { id: "calefaccion", label: "Calefacción", shortCode: "CAL", tabBg: "postit-peach text-[#4A2500]" },
  { id: "electricidad", label: "Electricidad", shortCode: "ELE", tabBg: "postit-yellow text-[#3E3300]" },
  { id: "albanileria", label: "Albañilería", shortCode: "ALB", tabBg: "postit-green text-[#1B3A24]" },
  { id: "pintura", label: "Pintura", shortCode: "PIN", tabBg: "postit-lavender text-[#4C1D95]" },
  { id: "otros", label: "Otros", shortCode: "OTR", tabBg: "postit-peach text-[#4A2500]" },
];

export const MATERIAL_UNIT_PRESETS = ["ud.", "m", "m²", "saco", "bote", "l"] as const;

export function getMaterialCategoryMeta(category: MaterialCategory): MaterialCategoryMeta {
  return (
    MATERIAL_CATEGORIES.find((c) => c.id === category) ??
    MATERIAL_CATEGORIES[MATERIAL_CATEGORIES.length - 1]!
  );
}

export function mapMaterialCategoryToCatalogCategory(category: MaterialCategory): CatalogCategory {
  switch (category) {
    case "fontaneria":
    case "calefaccion":
      return "Fontanería";
    case "electricidad":
      return "Electricidad";
    case "albanileria":
      return "Albañilería";
    case "pintura":
      return "Pintura";
    case "otros":
      return "General";
  }
}

export function materialUnitPriceToCents(unitPrice: number): number {
  if (!Number.isFinite(unitPrice) || unitPrice < 0) return 0;
  return Math.max(0, Math.round(unitPrice * 100));
}

export interface PredefinedMaterialSeed {
  id: string;
  name: string;
  category: MaterialCategory;
  unit_label: string;
  show_units_default: boolean;
}

export const PREDEFINED_MATERIALS: ReadonlyArray<PredefinedMaterialSeed> = [
  // Fontanería (6)
  {
    id: "mat_pre_fon_llave_escuadra",
    name: "Llave de corte escuadra",
    category: "fontaneria",
    unit_label: "ud.",
    show_units_default: true,
  },
  {
    id: "mat_pre_fon_latiguillo_trenzado",
    name: "Latiguillo trenzado",
    category: "fontaneria",
    unit_label: "ud.",
    show_units_default: true,
  },
  {
    id: "mat_pre_fon_tuberia_multicapa",
    name: "Tubería multicapa",
    category: "fontaneria",
    unit_label: "m",
    show_units_default: true,
  },
  {
    id: "mat_pre_fon_sifon_lavabo",
    name: "Sifón lavabo/fregadero",
    category: "fontaneria",
    unit_label: "ud.",
    show_units_default: true,
  },
  {
    id: "mat_pre_fon_griferia_monomando",
    name: "Grifería monomando",
    category: "fontaneria",
    unit_label: "ud.",
    show_units_default: true,
  },
  {
    id: "mat_pre_fon_silicona_teflon",
    name: "Silicona, teflón y pequeño material",
    category: "fontaneria",
    unit_label: "ud.",
    show_units_default: false,
  },

  // Calefacción (4)
  {
    id: "mat_pre_cal_caldera_condensacion",
    name: "Caldera mural de condensación",
    category: "calefaccion",
    unit_label: "ud.",
    show_units_default: false,
  },
  {
    id: "mat_pre_cal_termostato_digital",
    name: "Termostato digital",
    category: "calefaccion",
    unit_label: "ud.",
    show_units_default: false,
  },
  {
    id: "mat_pre_cal_radiador_aluminio",
    name: "Radiador de aluminio",
    category: "calefaccion",
    unit_label: "ud.",
    show_units_default: true,
  },
  {
    id: "mat_pre_cal_kit_llave_detentor",
    name: "Kit llave y detentor de radiador",
    category: "calefaccion",
    unit_label: "ud.",
    show_units_default: true,
  },

  // Electricidad (6)
  {
    id: "mat_pre_ele_magnetotermico",
    name: "Interruptor magnetotérmico",
    category: "electricidad",
    unit_label: "ud.",
    show_units_default: true,
  },
  {
    id: "mat_pre_ele_diferencial",
    name: "Interruptor diferencial",
    category: "electricidad",
    unit_label: "ud.",
    show_units_default: true,
  },
  {
    id: "mat_pre_ele_mecanismo_enchufe",
    name: "Mecanismo enchufe/interruptor",
    category: "electricidad",
    unit_label: "ud.",
    show_units_default: true,
  },
  {
    id: "mat_pre_ele_cable_unipolar",
    name: "Cable unipolar",
    category: "electricidad",
    unit_label: "m",
    show_units_default: true,
  },
  {
    id: "mat_pre_ele_caja_empalme",
    name: "Caja de empalme",
    category: "electricidad",
    unit_label: "ud.",
    show_units_default: true,
  },
  {
    id: "mat_pre_ele_foco_led",
    name: "Foco LED empotrable",
    category: "electricidad",
    unit_label: "ud.",
    show_units_default: true,
  },

  // Albañilería (6)
  {
    id: "mat_pre_alb_cemento_cola",
    name: "Saco de cemento cola",
    category: "albanileria",
    unit_label: "saco",
    show_units_default: true,
  },
  {
    id: "mat_pre_alb_mortero_yeso",
    name: "Saco de mortero/yeso",
    category: "albanileria",
    unit_label: "saco",
    show_units_default: true,
  },
  {
    id: "mat_pre_alb_pladur",
    name: "Placa de yeso laminado / Pladur",
    category: "albanileria",
    unit_label: "m²",
    show_units_default: true,
  },
  {
    id: "mat_pre_alb_azulejo_ceramico",
    name: "Azulejo / pavimento cerámico",
    category: "albanileria",
    unit_label: "m²",
    show_units_default: true,
  },
  {
    id: "mat_pre_alb_rodapie",
    name: "Rodapié",
    category: "albanileria",
    unit_label: "m",
    show_units_default: true,
  },
  {
    id: "mat_pre_alb_borada_juntas",
    name: "Borada / pasta de juntas",
    category: "albanileria",
    unit_label: "ud.",
    show_units_default: true,
  },

  // Pintura (4)
  {
    id: "mat_pre_pin_pintura_plastica",
    name: "Pintura plástica blanca",
    category: "pintura",
    unit_label: "bote",
    show_units_default: true,
  },
  {
    id: "mat_pre_pin_imprimacion_selladora",
    name: "Imprimación selladora",
    category: "pintura",
    unit_label: "bote",
    show_units_default: true,
  },
  {
    id: "mat_pre_pin_masilla_alisado",
    name: "Masilla de alisado / aguaplast",
    category: "pintura",
    unit_label: "ud.",
    show_units_default: true,
  },
  {
    id: "mat_pre_pin_cinta_carrocero",
    name: "Cinta de carrocero y papel protector",
    category: "pintura",
    unit_label: "ud.",
    show_units_default: false,
  },
];

/**
 * Inserta de forma idempotente el catálogo inicial predefinido de materiales
 * sin duplicar registros existentes ni sobrescribir precios/estados activados por el usuario.
 */
export async function seedPredefinedMaterials(
  executor: Pick<SqliteExecutor, "run">
): Promise<void> {
  const now = Date.now();
  for (const mat of PREDEFINED_MATERIALS) {
    await executor.run(
      `INSERT OR IGNORE INTO materials (
        id, name, category, unit_price, unit_label, show_units_default,
        is_predefined, is_active, created_at
      ) VALUES (?, ?, ?, 0, ?, ?, 1, 0, ?)`,
      [
        mat.id,
        mat.name,
        mat.category,
        mat.unit_label,
        mat.show_units_default ? 1 : 0,
        now,
      ]
    );
  }
}
