import UiProvider from '../src/app/providers/UiProvider';
import React from 'react';
import {createRoot} from 'react-dom/client';
import Payment from '../src/features/payments/PaymentSimulationModal';
createRoot(document.getElementById('root')!).render(<UiProvider><Payment open orderId="1" paymentType="DEPOSIT" amount={300000} onClose={()=>{}} onSuccess={()=>{}}/></UiProvider>);
