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

export interface EventItem {
  itemId: string;
  purchasePrice: number;
  purchaseQty: number;
  purchaseUnit: string;
  qty: number;
  qtyUnit: string;
  returned: number;
  returnedUnit: string;
}

export interface Event {
  id: string;
  name: string;
  date: string;
  location: string;
  responsible: string;
  status: "pending" | "active" | "closed";
  items: EventItem[];
  tags: { id: string; name: string; color: string }[];
  members: { id: string; name: string; email: string; role: string }[];
  attachments: { id: string; name: string; url: string; isCover: boolean }[];
  createdAt?: any;
  updatedAt?: any;
}

export function useEvents() {
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);

  const loadEvents = async () => {
    setLoading(true);
    try {
      const snap = await getDocs(query(collection(db, "events"), orderBy("date", "desc")));
      setEvents(snap.docs.map(d => ({ id: d.id, ...d.data() } as Event)));
    } catch (error) {
      console.error("Error loading events:", error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEvents();
  }, []);

  async function saveEvent(eventData: Partial<Event>, id?: string) {
    try {
      if (id) {
        await updateDoc(doc(db, "events", id), { ...eventData, updatedAt: serverTimestamp() });
      } else {
        await addDoc(collection(db, "events"), { ...eventData, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      }
      await loadEvents();
    } catch (error) {
      throw error;
    }
  }

  async function deleteEvent(id: string) {
    try {
      await deleteDoc(doc(db, "events", id));
      await loadEvents();
    } catch (error) {
      throw error;
    }
  }

  return {
    events,
    loading,
    saveEvent,
    deleteEvent,
    refresh: loadEvents
  };
}
