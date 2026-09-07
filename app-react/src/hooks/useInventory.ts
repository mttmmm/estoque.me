"use client";

import { useState, useEffect } from "react";
import {
  collection,
  getDocs,
  query,
  orderBy,
  doc,
  updateDoc,
  addDoc,
  deleteDoc,
  serverTimestamp
} from "firebase/firestore";
import { db } from "@/lib/firebase";

export interface InventoryItem {
  id: string;
  name: string;
  category: string;
  unit: string;
  quantity: number;
  minStock: number;
  lastPrice: number | null;
  notes: string;
  priceHistory: { price: number; date: string }[];
  createdAt?: any;
  updatedAt?: any;
}

export interface Asset {
  id: string;
  code: string;
  itemId: string;
  status: "available" | "in_event";
  currentEventId?: string;
  currentResponsibleId?: string;
  updatedAt?: any;
}

export function useInventory() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);

  const loadInventory = async () => {
    setLoading(true);
    try {
      const itemsSnap = await getDocs(query(collection(db, "items"), orderBy("name")));
      const itemsData = itemsSnap.docs.map(d => ({ id: d.id, ...d.data() } as InventoryItem));

      const assetsSnap = await getDocs(query(collection(db, "assets"), orderBy("code")));
      const assetsData = assetsSnap.docs.map(d => ({ id: d.id, ...d.data() } as Asset));

      setItems(itemsData);
      setAssets(assetsData);
    } catch (error) {
      console.error("Error loading inventory:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadInventory();
  }, []);

  async function saveItem(itemData: Partial<InventoryItem>, id?: string) {
    try {
      if (id) {
        await updateDoc(doc(db, "items", id), { ...itemData, updatedAt: serverTimestamp() });
      } else {
        await addDoc(collection(db, "items"), { ...itemData, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      await loadInventory();
    } catch (error) {
      throw error;
    }
  }

  async function deleteItem(id: string) {
    try {
      await deleteDoc(doc(db, "items", id));
      await loadInventory();
    } catch (error) {
      throw error;
    }
  }

  return {
    items,
    assets,
    loading,
    saveItem,
    deleteItem,
    refresh: loadInventory
  };
}
