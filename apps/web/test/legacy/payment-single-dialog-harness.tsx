import React from 'react';
import {createRoot} from 'react-dom/client';
import UiProvider from '../src/app/providers/UiProvider';
import CustomerQuote from '../src/features/manager/CustomerQuote';
createRoot(document.getElementById('root')!).render(<UiProvider><CustomerQuote orderId="1" orderCode="VCN-TEST" orderStatus="PREPARING"/></UiProvider>);
