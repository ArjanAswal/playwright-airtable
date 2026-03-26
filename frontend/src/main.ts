import { bootstrapApplication } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter, Routes } from '@angular/router';
import { provideAnimations } from '@angular/platform-browser/animations';
import { AllCommunityModule, ModuleRegistry } from 'ag-grid-community';
import { AppComponent } from './app/app.component';
import { AirtableIntegrationComponent } from './app/features/airtable-integration/airtable-integration.component';

ModuleRegistry.registerModules([AllCommunityModule]);

const routes: Routes = [
  { path: '', redirectTo: 'airtable-integration', pathMatch: 'full' },
  { path: 'airtable-integration', component: AirtableIntegrationComponent },
];

bootstrapApplication(AppComponent, {
  providers: [provideRouter(routes), provideHttpClient(), provideAnimations()],
}).catch(error => console.error(error));
