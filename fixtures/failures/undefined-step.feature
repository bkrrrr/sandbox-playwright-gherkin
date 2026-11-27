Feature: Undefined step
  No step definition matches "I clear completed" or "I rename ... to ...", so both get a snippet.

  Scenario: Clear completed todos
    Given I am signed in as "ada"
    When I add the todo "Buy milk"
    And I complete "Buy milk"
    And I clear completed
    And I rename "Buy milk" to "Buy oat milk" 2 times
    Then the list should have 0 items
