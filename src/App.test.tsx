import React from 'react';
import { render, screen } from '@testing-library/react';
import App from './App';

// Mock the service so the test does not load axios (ESM, not parseable by
// CRA's Jest) or hit the network.
jest.mock('./services/searchService', () => ({
  searchService: {
    search: async () => ({ products: [], total: 0, took: 0 }),
    getFilters: async () => ({ categories: [], brands: [], availabilityOptions: [] }),
    getSuggestions: async () => [],
  },
}));

test('renders the product search heading and search box', async () => {
  render(<App />);
  expect(screen.getByRole('heading', { name: /product search/i })).toBeInTheDocument();
  expect(await screen.findByPlaceholderText(/search for products/i)).toBeInTheDocument();
});
