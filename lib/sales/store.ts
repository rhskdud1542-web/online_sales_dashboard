import type { SupabaseClient } from "@supabase/supabase-js";
import { channelLabels } from "@/lib/sales/columns";
import { makeItemDedupeKey } from "@/lib/sales/parser";
import { normalizeProductName } from "@/lib/sales/normalize";
import type { ChannelCode, ColumnMapping, ParsedSalesRow, RowValidationError, UploadSummary } from "@/lib/types";

export type UploadMode = "append" | "replace_date" | "replace_file";
export type DuplicateAction = "skip" | "overwrite" | "cancel";

export interface CommitUploadInput {
  channelCode: ChannelCode;
  salesDate: string | null;
  fileName: string;
  fileHash: string;
  fileNote: string | null;
  mode: UploadMode;
  duplicateAction: DuplicateAction;
  mapping: ColumnMapping;
  headers: string[];
  rows: ParsedSalesRow[];
  errors: RowValidationError[];
}

interface ChannelRecord {
  id: string;
  code: ChannelCode;
  name: string;
}

async function ensureChannel(supabase: SupabaseClient, code: ChannelCode): Promise<ChannelRecord> {
  const { data, error } = await supabase
    .from("channels")
    .upsert({ code, name: channelLabels[code] }, { onConflict: "code" })
    .select("id, code, name")
    .single();
  if (error) throw error;
  return data as ChannelRecord;
}

async function ensureProduct(supabase: SupabaseClient, productName: string) {
  const normalizedName = normalizeProductName(productName);
  const { data, error } = await supabase
    .from("products")
    .upsert({ name: productName, normalized_name: normalizedName }, { onConflict: "normalized_name" })
    .select("id")
    .single();
  if (error) throw error;
  return data.id as string;
}

async function deleteExistingDateData(supabase: SupabaseClient, channelId: string, salesDate: string) {
  const { data: orders, error: orderError } = await supabase
    .from("sales_orders")
    .select("id")
    .eq("channel_id", channelId)
    .eq("order_date", salesDate);
  if (orderError) throw orderError;
  const ids = (orders ?? []).map((order: { id: string }) => order.id);
  if (ids.length === 0) return;
  const { error: itemError } = await supabase.from("sales_order_items").delete().in("order_id", ids);
  if (itemError) throw itemError;
  const { error: deleteError } = await supabase.from("sales_orders").delete().in("id", ids);
  if (deleteError) throw deleteError;
}

export async function commitUpload(supabase: SupabaseClient, input: CommitUploadInput): Promise<UploadSummary & { uploadId: string }> {
  const channel = await ensureChannel(supabase, input.channelCode);

  const existingFile = await supabase
    .from("sales_uploads")
    .select("id")
    .eq("channel_id", channel.id)
    .eq("file_hash", input.fileHash)
    .maybeSingle();
  if (existingFile.error) throw existingFile.error;
  if (existingFile.data && input.duplicateAction === "cancel") {
    throw new Error("동일한 파일이 이미 업로드되어 업로드를 취소했습니다.");
  }

  if (input.mode === "replace_date" && input.salesDate) {
    await deleteExistingDateData(supabase, channel.id, input.salesDate);
  }

  const { data: upload, error: uploadError } = await supabase
    .from("sales_uploads")
    .insert({
      channel_id: channel.id,
      sales_date: input.salesDate,
      file_name: input.fileName,
      file_hash: input.fileHash,
      file_note: input.fileNote,
      mode: input.mode,
      duplicate_action: input.duplicateAction,
      raw_columns: input.headers,
      mapping: input.mapping,
      total_rows: input.rows.length + input.errors.length,
      error_rows: input.errors.length,
      status: "processing"
    })
    .select("id")
    .single();
  if (uploadError) {
    if (uploadError.code === "23505" && input.duplicateAction === "skip") {
      return { uploadId: existingFile.data?.id ?? "", totalRows: input.rows.length, insertedRows: 0, duplicateRows: input.rows.length, errorRows: input.errors.length, grossSales: 0, netSales: 0 };
    }
    throw uploadError;
  }

  const uploadId = upload.id as string;
  let insertedRows = 0;
  let duplicateRows = 0;
  let grossSales = 0;
  let netSales = 0;

  if (input.errors.length) {
    const { error } = await supabase.from("sales_upload_errors").insert(
      input.errors.map((rowError) => ({
        upload_id: uploadId,
        channel_id: channel.id,
        file_name: input.fileName,
        row_number: rowError.rowNumber,
        error_code: rowError.code,
        error_message: rowError.message,
        raw_row: rowError.rawRow
      }))
    );
    if (error) throw error;
  }

  for (const row of input.rows) {
    const itemDedupeKey = makeItemDedupeKey(row);
    const existing = await supabase
      .from("sales_order_items")
      .select("id, order_id")
      .eq("channel_id", channel.id)
      .eq("item_dedupe_key", itemDedupeKey)
      .maybeSingle();
    if (existing.error) throw existing.error;

    if (existing.data && input.duplicateAction === "skip") {
      duplicateRows += 1;
      continue;
    }
    if (existing.data && input.duplicateAction === "overwrite") {
      const { error } = await supabase.from("sales_order_items").delete().eq("id", existing.data.id);
      if (error) throw error;
    }

    const productId = await ensureProduct(supabase, row.productName);
    const orderDedupeKey = row.orderNo
      ? `${input.channelCode}|${row.orderNo}`.toLowerCase()
      : `${input.channelCode}|${row.orderDate}|${row.productName}|${row.quantity}|${row.paidAmount}`.toLowerCase();

    const { data: order, error: orderError } = await supabase
      .from("sales_orders")
      .upsert(
        {
          channel_id: channel.id,
          order_no: row.orderNo,
          order_date: row.orderDate,
          order_status: row.orderStatus,
          buyer_id: row.buyerId,
          buyer_name: row.buyerName,
          region: row.region,
          raw_order: row.rawRow,
          upload_id: uploadId,
          dedupe_key: orderDedupeKey,
          updated_at: new Date().toISOString()
        },
        { onConflict: "channel_id,dedupe_key" }
      )
      .select("id")
      .single();
    if (orderError) throw orderError;

    const { error: itemError } = await supabase.from("sales_order_items").insert({
      order_id: order.id,
      channel_id: channel.id,
      product_id: productId,
      upload_id: uploadId,
      order_date: row.orderDate,
      order_no: row.orderNo,
      product_name: row.productName,
      option_name: row.optionName,
      quantity: row.quantity,
      list_amount: row.listAmount,
      discount_amount: row.discountAmount,
      shipping_fee: row.shippingFee,
      paid_amount: row.paidAmount,
      cancel_amount: row.cancelAmount,
      refund_amount: row.refundAmount,
      order_status: row.orderStatus,
      buyer_id: row.buyerId,
      buyer_name: row.buyerName,
      region: row.region,
      raw_row: row.rawRow,
      item_dedupe_key: itemDedupeKey
    });
    if (itemError) throw itemError;

    insertedRows += 1;
    grossSales += row.paidAmount;
    netSales += row.paidAmount - row.cancelAmount - row.refundAmount;
  }

  const { error: finalError } = await supabase
    .from("sales_uploads")
    .update({
      inserted_rows: insertedRows,
      duplicate_rows: duplicateRows,
      error_rows: input.errors.length,
      gross_sales: grossSales,
      net_sales: netSales,
      status: "completed"
    })
    .eq("id", uploadId);
  if (finalError) throw finalError;

  return {
    uploadId,
    totalRows: input.rows.length + input.errors.length,
    insertedRows,
    duplicateRows,
    errorRows: input.errors.length,
    grossSales,
    netSales
  };
}
