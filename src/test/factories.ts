import type { CartLine, Product } from "@/lib/product";

export function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    slug: "test-racket",
    name: "Test Racket",
    brand: "Test Brand",
    collection: "rackets",
    category: "Badminton racket",
    sport: "badminton",
    price: 10000,
    stock: 20,
    images: [{ src: "https://images.pexels.com/photos/1/test.jpeg", alt: "Test racket" }],
    description: "A racket for tests.",
    highlights: [],
    specs: [],
    ...overrides,
  };
}

export function makeCartLine(overrides: Partial<CartLine> = {}): CartLine {
  return {
    id: "test-racket",
    slug: "test-racket",
    name: "Test Racket",
    brand: "Test Brand",
    image: { src: "https://images.pexels.com/photos/1/test.jpeg", alt: "Test racket" },
    price: 10000,
    quantity: 1,
    maxQuantity: 10,
    ...overrides,
  };
}
