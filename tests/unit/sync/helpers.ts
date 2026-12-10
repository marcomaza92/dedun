import type { StoreProduct } from "@/lib/stores/types";

export function dinoProduct(over: Partial<StoreProduct> = {}): StoreProduct {
  return {
    store: "dino",
    storeProductId: "3040001",
    barcode: "7790000000001",
    name: "Yerba Mate 1 Kg",
    brand: "Marca",
    category: "Yerbas",
    categories: ["Yerbas", "Almacén"],
    price: 3499.5,
    listPrice: null,
    soldByWeight: false,
    structuredSize: { contenidoTotal: "1.00", rangocapacidad: "De 1 a 2 Kg." },
    inStock: true,
    url: "https://www.dinoonline.com.ar/super/producto/p/_/A-3040001-3040001-s",
    imageUrl: "https://www.dinoonline.com.ar/image.jpg",
    ...over,
  };
}
