<script setup lang="ts">
import { computed } from 'vue'
import type { ServiceImportCount, ServiceImportRow } from '../model/presentation'
import addIcon from './assets/row-added.svg?no-inline'
import skipIcon from './assets/row-skipped.svg?no-inline'
import errorIcon from './assets/row-error.svg?no-inline'

const actionIcons = { success: addIcon, neutral: skipIcon, danger: errorIcon }

const props = defineProps<{
  result: boolean
  counts: ServiceImportCount[]
  rows: ServiceImportRow[]
  issue?: { title: string; description: string } | undefined
}>()
const plural = new Intl.PluralRules('ru-RU')
const description = computed(() => {
  const quantity = props.rows.length
  const forms = props.result
    ? { one: 'услуга', few: 'услуги', many: 'услуг' }
    : { one: 'строка', few: 'строки', many: 'строк' }
  const form = plural.select(quantity)
  return `${quantity} ${form === 'one' || form === 'few' ? forms[form] : forms.many}`
})
</script>

<template>
  <dl :class="['import-counts', { 'import-counts--result': result }]">
    <div v-for="count in counts" :key="count.label" class="import-count">
      <dt>{{ count.label }}</dt>
      <dd :class="{ 'text-[#495b72]': !count.value }">{{ count.value }}</dd>
    </div>
  </dl>
  <aside v-if="issue" class="mt-4 rounded-2xl bg-panel px-3.5 py-3" role="alert">
    <p class="font-medium">{{ issue.title }}</p>
    <p class="mt-1">{{ issue.description }}</p>
  </aside>
  <section v-if="rows.length" class="mt-[18px] md:mt-6">
    <header class="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
      <h3 class="text-xl leading-[26px] font-semibold">
        {{ result ? 'Добавленные услуги' : issue ? 'Строки с ошибками' : 'Строки прайса' }}
      </h3>
      <p class="text-[15px] text-[#495b72]">{{ description }}</p>
    </header>
    <div class="import-list">
      <table
        class="import-rows"
        role="table"
        :aria-label="result ? 'Услуги в итоге импорта' : 'Строки прайса'"
      >
        <colgroup class="max-md:hidden">
          <col class="w-[5.3%] xl:w-[6%]" />
          <col class="w-[28.7%] xl:w-[25.3%]" />
          <col class="w-[18.3%] xl:w-[17.7%]" />
          <col class="w-[20.9%] xl:w-[16.9%]" />
          <col />
        </colgroup>
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">№</th>
            <th scope="col" role="columnheader">Услуга</th>
            <th scope="col" role="columnheader">Действие</th>
            <th scope="col" role="columnheader" class="text-right">Цена</th>
            <th scope="col" role="columnheader">{{ result ? 'Область' : 'Примечание' }}</th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          <tr v-for="row in rows" :key="row.rowNumber" class="import-row" role="row">
            <td role="cell" class="row-number text-[15px] text-[#495b72]">
              <span class="md:hidden">№ </span>{{ row.rowNumber }}
            </td>
            <th scope="row" role="rowheader" class="row-name wrap-anywhere">{{ row.name }}</th>
            <td role="cell" class="row-action">
              <span
                :class="[
                  'flex items-center gap-2 font-semibold',
                  { 'text-success': row.tone === 'success', 'text-danger': row.tone === 'danger' },
                ]"
              >
                <img :src="actionIcons[row.tone]" alt="" />
                {{ row.action }}
              </span>
            </td>
            <td
              role="cell"
              :class="[
                'row-price wrap-anywhere tabular-nums',
                { 'row-price-change': row.previousPrice },
              ]"
            >
              <div v-if="row.previousPrice" class="price-change">
                <div><span class="price-change-label">Было</span>{{ row.previousPrice }}</div>
                <span aria-hidden="true" class="text-[#495b72]">→</span>
                <div>
                  <span class="price-change-label">{{ result ? 'Стало' : 'Станет' }}</span
                  >{{ row.price }}
                </div>
              </div>
              <template v-else>{{ row.price }}</template>
            </td>
            <td
              role="cell"
              :class="[
                'row-detail text-[15px] wrap-anywhere text-[#495b72]',
                { 'max-md:hidden': !row.detail && !row.issues?.length },
              ]"
            >
              <p v-if="row.detail">{{ row.detail }}</p>
              <ul v-if="row.issues?.length" class="grid gap-2">
                <li v-for="(entry, index) in row.issues" :key="index">
                  <p v-if="entry.location" class="font-medium text-ink">{{ entry.location }}</p>
                  <p>{{ entry.description }}</p>
                </li>
              </ul>
              <span v-if="!row.detail && !row.issues?.length">—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.import-counts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin-top: 20px;
  border: 1px solid var(--color-line);
  border-radius: 16px;
}
.import-count {
  display: flex;
  flex-direction: column-reverse;
  justify-content: flex-end;
  padding: 12px;
}
.import-count:nth-child(even) {
  border-inline-start: 1px solid var(--color-line);
}
.import-count:nth-child(n + 3) {
  border-top: 1px solid var(--color-line);
}
.import-counts--result .import-count:nth-child(3):last-child {
  grid-column: 1 / -1;
}
.import-count dt {
  color: #495b72;
  font-size: 15px;
}
.import-count dd {
  font-size: 28px;
  font-weight: 600;
  line-height: 34px;
}
.import-rows {
  width: 100%;
  text-align: left;
}
.row-name {
  font-weight: 500;
}
.row-price {
  text-align: right;
  font-weight: 500;
}
.price-change {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 12px;
  background: var(--color-panel);
  text-align: left;
}
.price-change-label {
  display: block;
  color: #495b72;
  font-size: 15px;
  font-weight: 400;
}
.row-action img {
  flex: none;
}
@media (max-width: 767px) {
  .import-rows,
  .import-rows tbody {
    display: grid;
    gap: 10px;
  }
  .import-rows thead {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .import-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr);
    align-items: baseline;
    gap: 8px 12px;
    padding: 14px 16px;
    border: 1px solid var(--color-line);
    border-radius: 16px;
  }
  .row-name,
  .row-action {
    grid-column: span 2;
  }
  .row-price-change {
    grid-column: 1 / -1;
    text-align: left;
  }
  .row-detail {
    grid-column: 1 / -1;
  }
}
@media (min-width: 768px) {
  .import-list {
    overflow: hidden;
    border: 1px solid var(--color-line);
    border-radius: 16px;
  }
  .import-rows {
    table-layout: fixed;
  }
  .import-rows th,
  .import-rows td {
    padding: 13px 8px;
  }
  .import-rows th:first-child,
  .import-rows td:first-child {
    padding-inline-start: 16px;
  }
  .import-rows th:last-child,
  .import-rows td:last-child {
    padding-inline-end: 16px;
  }
  .import-rows thead th {
    background: #edf4ff;
    font-weight: 500;
  }
  .import-rows tbody tr {
    border-top: 1px solid var(--color-line);
  }
  .import-counts {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
  .import-counts--result {
    grid-auto-columns: minmax(0, 1fr);
    grid-auto-flow: column;
    grid-template-columns: none;
  }
  .import-count + .import-count {
    position: relative;
    border: 0;
  }
  .import-count + .import-count::before {
    position: absolute;
    inset-inline-start: 0;
    top: 50%;
    width: 1px;
    height: 70%;
    max-height: 42px;
    background: var(--color-line);
    content: '';
    translate: 0 -50%;
  }
  .import-counts--result .import-count:nth-child(3):last-child {
    grid-column: auto;
  }
}
@media (min-width: 1280px) {
  .import-count {
    flex-direction: row-reverse;
    align-items: center;
    justify-content: flex-end;
    gap: 24px;
    padding: 14px 20px;
  }
  .import-rows th:first-child,
  .import-rows td:first-child {
    padding-inline-start: 20px;
  }
  .import-rows thead th {
    padding-block: 14px;
  }
  .import-rows tbody th,
  .import-rows tbody td {
    padding-block: 15px;
  }
}
</style>
