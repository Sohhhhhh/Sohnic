import {
  eq,
  getTableColumns,
  SQL,
  and,
  desc,
  lte,
  gte,
  sum,
} from 'drizzle-orm';

import {
  purchaseOrders,
  purchaseRequests,
  purchaseOrderItems,
  supplierQuotations,
} from '../../drizzle/schema';
import { db } from '../config/drizzle';
import {
  CreatePurchaseOrderData,
  CreatePurchaseOrderItemData,
} from '../dtos/purchasing/createPurchaseOrder.dto';
import { IPurchaseOrdersRepository, TX } from '../interfaces';
import { FilterPurchaseOrdersDto } from '../dtos/purchasing/filterPurchaseOrders.dto';

export class PurchaseOrdersRepository implements IPurchaseOrdersRepository {
  async createOrder(dto: CreatePurchaseOrderData, tx?: TX) {
    const client = tx || db;

    const result = await client.insert(purchaseOrders).values(dto).returning();

    return result[0];
  }

  async createManyItems(dto: CreatePurchaseOrderItemData[], tx?: TX) {
    const client = tx || db;
    await client.insert(purchaseOrderItems).values(dto);
  }

  async getAllOrders(page: number, limit: number, q?: FilterPurchaseOrdersDto) {
    const offset = (page - 1) * limit;

    const conditions = [
      q?.status ? eq(purchaseOrders.status, q.status) : undefined,
      q?.supplierId ? eq(purchaseOrders.supplierId, q.supplierId) : undefined,
      q?.branchId ? eq(purchaseRequests.branchId, q.branchId) : undefined,
    ].filter(Boolean) as SQL[];

    return db
      .select({ ...getTableColumns(purchaseOrders) })
      .from(purchaseOrders)
      .innerJoin(
        supplierQuotations,
        eq(purchaseOrders.quotationId, supplierQuotations.id),
      )
      .innerJoin(
        purchaseRequests,
        eq(supplierQuotations.purchaseRequestId, purchaseRequests.id),
      )
      .where(conditions.length ? and(...conditions) : undefined)
      .limit(limit)
      .offset(offset)
      .orderBy(desc(purchaseOrders.createdAt));
  }

  async getOrder(id: string) {
    return db.query.purchaseOrders.findFirst({
      where: eq(purchaseOrders.id, id),
      with: {
        items: {
          columns: {
            id: false,
            orderId: false,
          },
        },
      },
    });
  }

  async getOrderByQuotationId(id: string) {
    return db.query.purchaseOrders.findFirst({
      where: eq(purchaseOrders.quotationId, id),
    });
  }

  async updateOrder(
    id: string,
    data: Partial<typeof purchaseOrders.$inferInsert>,
    tx?: TX,
  ) {
    const client = tx || db;

    const result = await client
      .update(purchaseOrders)
      .set(data)
      .where(eq(purchaseOrders.id, id))
      .returning();

    return result[0];
  }

  async getTotalExpenses(branchId: string, from: Date, to: Date) {
    const [expenses] = await db
      .select({ total: sum(purchaseOrders.totalPrice) })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.branchId, branchId),
          eq(purchaseOrders.status, 'delivered'),
          gte(purchaseOrders.actualDeliveryDate, localDate(from)),
          lte(purchaseOrders.actualDeliveryDate, localDate(to)),
        ),
      );

    return +(expenses.total ?? 0);
  }
}

function localDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
