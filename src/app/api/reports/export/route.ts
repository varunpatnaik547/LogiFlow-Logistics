import { reportFilters, loadReport } from '@/lib/reports';
import { csvCell } from '@/lib/customer-csv';

export async function GET(request: Request) {
  const url = new URL(request.url);
  const parsed = reportFilters.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return new Response('Invalid report filters', { status: 400 });
  if (parsed.data.from && parsed.data.to && parsed.data.from > parsed.data.to) return new Response('Invalid date range', { status: 400 });
  const { rows, count, columns } = await loadReport(parsed.data, true);
  if (count > 5000) return new Response('Report exceeds 5,000 rows; narrow the date range', { status: 413 });
  const body = '\uFEFF' + [columns.map(csvCell).join(','), ...rows.map(row => columns.map(column => csvCell(row[column])).join(','))].join('\r\n') + '\r\n';
  return new Response(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="logiflow-${parsed.data.kind}-report.csv"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}
