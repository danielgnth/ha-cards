import "./card";
import "./panel";

interface CustomCard {
  type: string;
  name: string;
  description: string;
  preview: boolean;
}

declare global {
  interface Window {
    customCards?: CustomCard[];
  }
}

/** Offers the card in the dashboard's card picker. */
export function registerCard(): void {
  window.customCards ??= [];
  const cards = window.customCards;
  if (cards.some((card) => card.type === "room-panels-card")) return;
  cards.push({
    type: "room-panels-card",
    name: "Room Panel",
    description: "Scenes, lights, shutters and heating of one room.",
    preview: true,
  });
}
