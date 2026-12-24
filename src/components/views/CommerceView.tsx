import { Package, Plus, Search, ShoppingCart, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { apiRequest } from '../../api';
import type { CartState, OrderRecord, ProductRecord } from '../../types';

interface CommerceViewProps {
  products: ProductRecord[];
  cart: CartState;
  mode: 'sales' | 'products';
  sessionId: string;
  onCartChange: (cart: CartState) => void;
  onRefresh: () => Promise<void>;
}

export function CommerceView({
  products,
  cart,
  mode,
  sessionId,
  onCartChange,
  onRefresh,
}: CommerceViewProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [couponInput, setCouponInput] = useState(cart.couponCode || '');
  const [couponMsg, setCouponMsg] = useState('');
  const [orderNum, setOrderNum] = useState('');
  const [orderEmail, setOrderEmail] = useState('');
  const [orderResult, setOrderResult] = useState<OrderRecord | null>(null);
  const [orderError, setOrderError] = useState('');
  const [adding, setAdding] = useState(false);
  const [newProd, setNewProd] = useState({ name: '', sku: '', category: 'Laptops', price: '', stockQty: '10', shortDescription: '' });

  const categories = ['All', ...Array.from(new Set(products.map((p) => p.category)))];
  const filtered = products.filter((p) => {
    if (category !== 'All' && p.category !== category) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return `${p.name} ${p.sku} ${p.shortDescription}`.toLowerCase().includes(q);
    }
    return true;
  });

  const handleAddToCart = async (productId: string) => {
    const updated = await apiRequest<CartState>(`/cart/${sessionId}/add`, {
      method: 'POST',
      body: JSON.stringify({ productId, quantity: 1 }),
    });
    onCartChange(updated);
  };

  const handleRemoveCart = async (productId: string) => {
    const updated = await apiRequest<CartState>(`/cart/${sessionId}/remove`, {
      method: 'POST',
      body: JSON.stringify({ productId }),
    });
    onCartChange(updated);
  };

  const handleApplyCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setCouponMsg('');
    try {
      const updated = await apiRequest<CartState>(`/cart/${sessionId}/coupon`, {
        method: 'POST',
        body: JSON.stringify({ code: couponInput }),
      });
      onCartChange(updated);
      setCouponMsg(updated.couponCode ? `Applied ${updated.couponCode}.` : 'Coupon cleared.');
    } catch (err) {
      setCouponMsg(err instanceof Error ? err.message : 'Invalid coupon.');
    }
  };

  const handleVerifyOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setOrderError('');
    setOrderResult(null);
    try {
      const res = await apiRequest<OrderRecord>('/orders/verify-lookup', {
        method: 'POST',
        body: JSON.stringify({ orderNumber: orderNum, email: orderEmail }),
      });
      setOrderResult(res);
    } catch (err) {
      setOrderError(err instanceof Error ? err.message : 'Verification failed.');
    }
  };

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/products', {
      method: 'POST',
      body: JSON.stringify({
        ...newProd,
        price: Number(newProd.price),
        stockQty: Number(newProd.stockQty),
      }),
    });
    setNewProd({ name: '', sku: '', category: 'Laptops', price: '', stockQty: '10', shortDescription: '' });
    setAdding(false);
    await onRefresh();
  };

  const handleDeleteProduct = async (id: string) => {
    await apiRequest(`/products/${id}`, { method: 'DELETE' });
    await onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[var(--nx-border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[var(--nx-text)]">
            {mode === 'sales' ? 'Sales Intelligence & Cart Assistant' : 'WooCommerce Product Catalog'}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--nx-muted)]">
            Real-time catalog lookup, budget filtering, variation-aware cart actions, and identity-verified order assistance.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#674399] whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Product
        </button>
      </div>

      {adding && (
        <form
          onSubmit={handleCreateProduct}
          className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-6 space-y-4"
        >
          <h2 className="text-[15px] font-semibold text-[var(--nx-text)]">New Catalog Product</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <input
              required
              placeholder="Product name"
              value={newProd.name}
              onChange={(e) => setNewProd({ ...newProd, name: e.target.value })}
              className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
            />
            <input
              placeholder="SKU (optional)"
              value={newProd.sku}
              onChange={(e) => setNewProd({ ...newProd, sku: e.target.value })}
              className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
            />
            <input
              placeholder="Category"
              value={newProd.category}
              onChange={(e) => setNewProd({ ...newProd, category: e.target.value })}
              className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
            />
            <input
              required
              type="number"
              step="0.01"
              min="1"
              placeholder="Price (USD)"
              value={newProd.price}
              onChange={(e) => setNewProd({ ...newProd, price: e.target.value })}
              className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
            />
            <input
              type="number"
              min="0"
              placeholder="Stock qty"
              value={newProd.stockQty}
              onChange={(e) => setNewProd({ ...newProd, stockQty: e.target.value })}
              className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
            />
            <input
              placeholder="Short description"
              value={newProd.shortDescription}
              onChange={(e) => setNewProd({ ...newProd, shortDescription: e.target.value })}
              className="rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[13px] text-[var(--nx-text)]"
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="rounded-lg bg-[#7F54B3] px-4 py-2 text-[13px] font-medium text-white">
              Save Product
            </button>
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="rounded-lg border border-[var(--nx-border)] px-4 py-2 text-[13px] font-medium text-[var(--nx-text)]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-8 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[var(--nx-muted)]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products or SKU..."
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface)] pl-9 pr-3 py-2 text-[13px] text-[var(--nx-text)]"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[var(--nx-surface-subtle)] p-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-md px-3 py-1 text-[12px] font-medium whitespace-nowrap ${
                    category === cat
                      ? 'bg-[var(--nx-surface)] text-[var(--nx-text)] shadow-sm'
                      : 'text-[var(--nx-muted)] hover:text-[var(--nx-text)]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] px-6 py-16 text-center">
              <p className="text-[14px] font-medium text-[var(--nx-text)]">No products found</p>
              <p className="mt-1 text-[13px] text-[var(--nx-muted)]">Add products above or restore demo mode in Overview.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {filtered.map((p) => (
                <div
                  key={p.id}
                  className="flex flex-col overflow-hidden rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)]"
                >
                  <div className="aspect-[4/3] w-full bg-[var(--nx-surface-subtle)] overflow-hidden">
                    {p.imageUrl ? (
                      <img
                        src={p.imageUrl}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[var(--nx-muted)]">
                        <Package className="h-10 w-10" />
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="text-[11px] font-mono text-[var(--nx-muted)]">
                      {p.category} · {p.sku} · {p.stockQty} in stock
                    </div>
                    <h3 className="mt-1 text-[15px] font-semibold text-[var(--nx-text)]">{p.name}</h3>
                    <p className="mt-1 text-[12px] text-[var(--nx-muted)] line-clamp-2">{p.shortDescription}</p>
                    <div className="mt-auto flex items-center justify-between gap-2 pt-4">
                      <div className="tabular-nums">
                        <span className="text-[17px] font-semibold text-[var(--nx-text)]">
                          ${p.salePrice ?? p.price}
                        </span>
                        {p.salePrice && (
                          <span className="ml-2 text-[12px] text-[var(--nx-muted)] line-through">${p.price}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleAddToCart(p.id)}
                          disabled={p.stockStatus === 'out_of_stock'}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#7F54B3] px-3 py-1.5 text-[12px] font-medium text-white hover:bg-[#674399] disabled:opacity-40 whitespace-nowrap"
                        >
                          <ShoppingCart className="h-3.5 w-3.5" />
                          Add to cart
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteProduct(p.id)}
                          aria-label="Delete product"
                          className="rounded-lg border border-[var(--nx-border)] p-1.5 text-[var(--nx-muted)] hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="xl:col-span-4 space-y-6">
          {/* Active Session Cart */}
          <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5">
            <h2 className="text-[15px] font-semibold text-[var(--nx-text)]">Session Cart</h2>
            <p className="mt-0.5 text-[12px] text-[var(--nx-muted)]">
              Synced with the live chatbot&apos;s <span className="font-mono">add_to_cart</span> tool.
            </p>
            {cart.items.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-[var(--nx-muted)]">
                Cart is empty. Ask Nexora to recommend a laptop or click Add to cart.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-[var(--nx-border)]">
                {cart.items.map((item) => (
                  <div key={item.productId} className="flex items-center justify-between gap-2 py-2.5 text-[13px]">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[var(--nx-text)]">{item.name}</div>
                      <div className="text-[11px] tabular-nums text-[var(--nx-muted)]">
                        {item.quantity} × ${item.unitPrice}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveCart(item.productId)}
                      className="text-[11px] text-[var(--nx-muted)] hover:text-red-600"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={handleApplyCoupon} className="mt-4 flex gap-2">
              <input
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder="Coupon (NEXORA10)"
                className="flex-1 rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-1.5 text-[12px] text-[var(--nx-text)]"
              />
              <button
                type="submit"
                className="rounded-lg border border-[var(--nx-border)] px-3 py-1.5 text-[12px] font-medium text-[var(--nx-text)] hover:bg-[var(--nx-surface-subtle)]"
              >
                Apply
              </button>
            </form>
            {couponMsg && <p className="mt-1.5 text-[11px] text-[#7F54B3] dark:text-[#C4A8EE]">{couponMsg}</p>}
            <dl className="mt-4 space-y-1 border-t border-[var(--nx-border)] pt-3 text-[13px] tabular-nums">
              <div className="flex justify-between text-[var(--nx-muted)]">
                <dt>Subtotal</dt>
                <dd>${cart.subtotal.toFixed(2)}</dd>
              </div>
              {cart.discountAmount > 0 && (
                <div className="flex justify-between text-[#7F54B3] dark:text-[#C4A8EE]">
                  <dt>Discount ({cart.couponCode})</dt>
                  <dd>-${cart.discountAmount.toFixed(2)}</dd>
                </div>
              )}
              <div className="flex justify-between font-semibold text-[var(--nx-text)]">
                <dt>Total</dt>
                <dd>${cart.total.toFixed(2)}</dd>
              </div>
            </dl>
          </div>

          {/* Identity-verified Order Lookup */}
          <div className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface)] p-5">
            <h2 className="text-[15px] font-semibold text-[var(--nx-text)]">Verified Order Lookup</h2>
            <p className="mt-0.5 text-[12px] text-[var(--nx-muted)]">
              Requires both order number and matching billing email. Demo: <span className="font-mono">NX-1042</span> / <span className="font-mono">amina@example.com</span>
            </p>
            <form onSubmit={handleVerifyOrder} className="mt-4 space-y-2.5">
              <input
                required
                value={orderNum}
                onChange={(e) => setOrderNum(e.target.value)}
                placeholder="Order number (e.g., NX-1042)"
                className="w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[12px] text-[var(--nx-text)]"
              />
              <input
                required
                type="email"
                value={orderEmail}
                onChange={(e) => setOrderEmail(e.target.value)}
                placeholder="Billing email"
                className="w-full rounded-lg border border-[var(--nx-border)] bg-transparent px-3 py-2 text-[12px] text-[var(--nx-text)]"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-[#7F54B3] py-2 text-[12px] font-medium text-white hover:bg-[#674399]"
              >
                Verify & Lookup Order
              </button>
            </form>
            {orderError && <p className="mt-2 text-[12px] text-red-600">{orderError}</p>}
            {orderResult && (
              <div className="mt-3 rounded-lg bg-[var(--nx-surface-subtle)] p-3 text-[12px] text-[var(--nx-text)] space-y-1">
                <div className="font-semibold">
                  Order {orderResult.orderNumber} · {orderResult.status}
                </div>
                <div className="tabular-nums text-[var(--nx-muted)]">
                  Total: ${orderResult.total} · Ship to: {orderResult.shippingCity}
                </div>
                {orderResult.trackingCode && (
                  <div className="font-mono text-[11px] text-[#7F54B3] dark:text-[#C4A8EE]">
                    {orderResult.carrier}: {orderResult.trackingCode}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
